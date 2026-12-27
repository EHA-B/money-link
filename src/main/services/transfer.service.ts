import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type {
  TransferChargeDto,
  TransferDetailDto,
  TransferDto
} from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { CashboxRepository } from '../repositories/cashbox.repository';
import { CustomerRepository } from '../repositories/customer.repository';
import { PartnerRepository } from '../repositories/partner.repository';
import { ReferenceRepository } from '../repositories/reference.repository';
import { NotificationRepository } from '../repositories/system.repository';
import { TransferRepository } from '../repositories/transfer.repository';
import { UserRepository } from '../repositories/user.repository';
import { runIdempotent } from '../utils/idempotency';
import { oppositeDirection } from '../utils/ledger';
import { maskSensitiveValue } from '../utils/logger';
import {
  compareMoney,
  convertAmount,
  toNonNegativeStorageString,
  toPositiveStorageString,
  toRateString,
  toStorageString
} from '../utils/money';
import { generateUuid, nextDocumentNumber } from '../utils/uuid';
import {
  addTransferChargeSchema,
  cancelTransferSchema,
  createTransferSchema,
  searchTransfersSchema,
  transitionTransferStatusSchema
} from '../validators/operations.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';

/**
 * Explicit transfer state machine.
 * Invalid transitions (e.g., DELIVERED -> PROCESSING) are strictly rejected.
 */
export const TRANSFER_ALLOWED_TRANSITIONS: Readonly<Record<string, ReadonlyArray<string>>> = {
  PENDING: ['PROCESSING', 'READY', 'CANCELLED'],
  PROCESSING: ['READY', 'CANCELLED'],
  READY: ['DELIVERED', 'CANCELLED', 'RETURNED'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: []
};

export class TransferService {
  constructor(
    private readonly db: Knex,
    private readonly transferRepo: TransferRepository,
    private readonly customerRepo: CustomerRepository,
    private readonly partnerRepo: PartnerRepository,
    private readonly cashboxRepo: CashboxRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly syncOutbox: SyncOutboxService,
    private readonly notificationRepo?: NotificationRepository,
    private readonly userRepo?: UserRepository
  ) {}

  private async notifyPermissions(
    trx: Knex.Transaction,
    permissionCodes: string[],
    data: { title: string; message: string; transferId: number }
  ): Promise<void> {
    if (!this.notificationRepo || !this.userRepo) return;
    const recipientIds = await this.userRepo.listActiveUserIdsByPermissions(permissionCodes, trx);
    for (const userId of recipientIds) {
      await this.notificationRepo.insert(
        {
          userId,
          title: data.title,
          message: data.message,
          notificationType: 'TRANSFER',
          transferId: data.transferId
        },
        trx
      );
    }
  }

  /**
   * Atomic + idempotent transfer creation:
   * - Freezes exchange_rate permanently on the transfer row.
   * - Strictly separates funding source: customer -> cashboxId, partner -> partner account (never both).
   * - Incoming partner transfer debits partner account (SENT_TO_PARTNER OUT), consistent with settlement sign.
   * - Posts feeAmount > 0 atomically to cashbox (REVENUE IN) or sender partner account (EXPENSE OUT).
   * - Assigns sequential collision-free document number via document_sequences.
   */
  async createTransfer(input: unknown): Promise<TransferDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'TRANSFER_CREATE');
    const parsed = createTransferSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'TRANSFER_CREATE',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          // 1. Validate currencies
          const [srcCurr, destCurr] = await Promise.all([
            this.refRepo.findCurrencyById(parsed.sourceCurrencyId, trx),
            this.refRepo.findCurrencyById(parsed.destinationCurrencyId, trx)
          ]);
          if (!srcCurr || !srcCurr.isActive) {
            throw new AppError('CURRENCY_NOT_FOUND', 'Source currency not found or inactive');
          }
          if (!destCurr || !destCurr.isActive) {
            throw new AppError('CURRENCY_NOT_FOUND', 'Destination currency not found or inactive');
          }

          // 2. Validate sender/receiver parties
          if (parsed.senderCustomerId != null) {
            const c = await this.customerRepo.findById(parsed.senderCustomerId, trx);
            if (!c || !c.isActive) throw new AppError('CUSTOMER_NOT_FOUND', 'Sender customer not found or inactive');
          }
          if (parsed.senderPartnerId != null) {
            const p = await this.partnerRepo.findById(parsed.senderPartnerId, trx);
            if (!p || !p.isActive) throw new AppError('PARTNER_NOT_FOUND', 'Sender partner not found or inactive');
          }
          if (parsed.onBehalfOfCustomerId != null) {
            const c = await this.customerRepo.findById(parsed.onBehalfOfCustomerId, trx);
            if (!c || !c.isActive) throw new AppError('CUSTOMER_NOT_FOUND', 'On-behalf-of customer not found or inactive');
          }
          if (parsed.receiverCustomerId != null) {
            const c = await this.customerRepo.findById(parsed.receiverCustomerId, trx);
            if (!c || !c.isActive) throw new AppError('CUSTOMER_NOT_FOUND', 'Receiver customer not found or inactive');
          }

          // 3. Determine exchange rate (frozen snapshot on transfer)
          let effectiveRate: string;
          if (parsed.sourceCurrencyId === parsed.destinationCurrencyId) {
            effectiveRate = toRateString('1', 8);
          } else if (parsed.exchangeRate != null) {
            effectiveRate = toRateString(parsed.exchangeRate, 8);
          } else {
            const latest = await this.refRepo.findLatestExchangeRate(
              parsed.sourceCurrencyId,
              parsed.destinationCurrencyId,
              'STANDARD',
              trx
            );
            if (!latest) {
              throw new AppError(
                'EXCHANGE_RATE_NOT_FOUND',
                'No exchange rate provided and no active rate found for this currency pair'
              );
            }
            effectiveRate = toRateString(latest.rate, 8);
          }

          const srcAmountStr = toPositiveStorageString(parsed.sourceAmount, srcCurr.decimalPlaces, 'sourceAmount');
          const feeAmountStr = toNonNegativeStorageString(parsed.feeAmount, srcCurr.decimalPlaces, 'feeAmount');
          const destAmountStr = toPositiveStorageString(
            convertAmount(srcAmountStr, effectiveRate, destCurr.decimalPlaces),
            destCurr.decimalPlaces,
            'destinationAmount'
          );

          // 4. Load PENDING status
          const pendingStatus = await this.refRepo.findTransferStatusByCode('PENDING', trx);
          if (!pendingStatus) throw new AppError('INTERNAL_ERROR', 'Transfer status PENDING is missing');

          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const transferUuid = generateUuid();
          const transferNumber = await nextDocumentNumber(trx, 'TR');

          // 5. Insert transfer
          const transferId = await this.transferRepo.insert(
            {
              uuid: transferUuid,
              deviceId,
              transferNumber,
              transferType: parsed.transferType,
              senderCustomerId: parsed.senderCustomerId ?? null,
              senderPartnerId: parsed.senderPartnerId ?? null,
              onBehalfOfCustomerId: parsed.onBehalfOfCustomerId ?? null,
              receiverCustomerId: parsed.receiverCustomerId ?? null,
              sourceCurrencyId: parsed.sourceCurrencyId,
              destinationCurrencyId: parsed.destinationCurrencyId,
              sourceAmount: srcAmountStr,
              exchangeRate: effectiveRate,
              destinationAmount: destAmountStr,
              feeAmount: feeAmountStr,
              statusId: pendingStatus.id,
              notes: parsed.notes ?? null,
              createdBy: user.id
            },
            trx
          );

          // 6. Initial status history
          await this.transferRepo.insertStatusHistory(
            {
              transferId,
              statusId: pendingStatus.id,
              notes: 'Transfer created',
              createdBy: user.id
            },
            trx
          );

          // 7. Partner ledger entry if sent by external partner (partner owes us the transfer amount)
          if (parsed.senderPartnerId != null) {
            let account = await this.partnerRepo.findAccountByPartnerAndCurrency(
              parsed.senderPartnerId,
              parsed.sourceCurrencyId,
              trx
            );
            if (!account) {
              const newAccId = await this.partnerRepo.insertAccount(
                {
                  uuid: generateUuid(),
                  deviceId,
                  partnerId: parsed.senderPartnerId,
                  currencyId: parsed.sourceCurrencyId,
                  openingBalance: toStorageString(0, srcCurr.decimalPlaces)
                },
                trx
              );
              account = await this.partnerRepo.findAccountById(newAccId, trx);
            }
            if (!account) throw new AppError('PARTNER_ACCOUNT_NOT_FOUND', 'Unable to resolve sender partner account');

            await this.partnerRepo.insertTransaction(
              {
                uuid: generateUuid(),
                deviceId,
                partnerAccountId: account.id,
                transferId,
                transactionType: 'SENT_TO_PARTNER',
                direction: 'OUT',
                amount: srcAmountStr,
                description: `Incoming transfer receivable ${transferNumber}`,
                createdBy: user.id
              },
              trx
            );

            // Post transfer fee owed by partner atomically
            if (compareMoney(feeAmountStr, 0) > 0) {
              await this.partnerRepo.insertTransaction(
                {
                  uuid: generateUuid(),
                  deviceId,
                  partnerAccountId: account.id,
                  transferId,
                  transactionType: 'EXPENSE',
                  direction: 'OUT',
                  amount: feeAmountStr,
                  description: `Transfer fee for ${transferNumber}`,
                  createdBy: user.id
                },
                trx
              );
            }
          }

          // 8. Customer cashbox inflow (+ transfer fee revenue atomically)
          if (parsed.cashboxId != null) {
            const cashbox = await this.cashboxRepo.findRawById(parsed.cashboxId, trx);
            if (!cashbox) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
            if (Number(cashbox.is_active) !== 1) throw new AppError('CASHBOX_INACTIVE', 'Cashbox is inactive');
            if (cashbox.currency_id !== parsed.sourceCurrencyId) {
              throw new AppError('CURRENCY_MISMATCH', 'Cashbox currency must match transfer source currency');
            }

            await this.cashboxRepo.insertTransaction(
              {
                uuid: generateUuid(),
                deviceId,
                cashboxId: parsed.cashboxId,
                transferId,
                partnerId: null,
                transactionType: 'TRANSFER_IN',
                direction: 'IN',
                amount: srcAmountStr,
                description: `Transfer in ${transferNumber}`,
                createdBy: user.id
              },
              trx
            );

            if (compareMoney(feeAmountStr, 0) > 0) {
              await this.cashboxRepo.insertTransaction(
                {
                  uuid: generateUuid(),
                  deviceId,
                  cashboxId: parsed.cashboxId,
                  transferId,
                  partnerId: null,
                  transactionType: 'REVENUE',
                  direction: 'IN',
                  amount: feeAmountStr,
                  description: `Transfer fee for ${transferNumber}`,
                  createdBy: user.id
                },
                trx
              );
            }
          }

          const transfer = await this.transferRepo.findById(transferId, trx);
          if (!transfer) throw new AppError('TRANSFER_NOT_FOUND', 'Failed to load created transfer');
          const statusHistory = await this.transferRepo.getStatusHistory(transferId, trx);

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'transfers',
            recordId: transferId,
            action: 'CREATE',
            newValues: transfer
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'transfers',
            entityUuid: transferUuid,
            operation: 'CREATE',
            payload: transfer as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return {
            transfer,
            statusHistory,
            delivery: null,
            charges: []
          };
        }
      );
    });
  }

  private async postCompensatingReversals(
    trx: Knex.Transaction,
    transfer: TransferDto,
    reason: string,
    actionLabel: string,
    userId: number
  ): Promise<void> {
    const deviceId = await this.refRepo.getSetting('device_id', trx);

    // Compensating reversals for linked cashbox transactions
    const cbTxs = await this.cashboxRepo.listTransactionsByTransferId(transfer.id, trx);
    const cbReversedIds = new Set(
      cbTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
    );
    const unreversedCb = cbTxs.filter((tx) => tx.transactionType !== 'REVERSAL' && !cbReversedIds.has(tx.id));

    // Pre-check aggregate balance impact per cashbox before inserting OUT reversals
    const deltaByCashbox = new Map<number, number>();
    for (const tx of unreversedCb) {
      const revDir = oppositeDirection(tx.direction);
      if (revDir === 'OUT') {
        const cbRaw = await this.cashboxRepo.findRawById(tx.cashboxId, trx);
        if (cbRaw) {
          const cbDto = await this.cashboxRepo.hydrateDto(cbRaw, trx);
          const pendingOut = deltaByCashbox.get(tx.cashboxId) ?? 0;
          if (compareMoney(cbDto.currentBalance, Number(tx.amount) + pendingOut) < 0) {
            throw new AppError(
              'INSUFFICIENT_CASHBOX_BALANCE',
              `Insufficient cashbox balance to reverse ${actionLabel} transfer movement`
            );
          }
          deltaByCashbox.set(tx.cashboxId, pendingOut + Number(tx.amount));
        }
      }
    }

    for (const tx of unreversedCb) {
      const revDir = oppositeDirection(tx.direction);
      await this.cashboxRepo.insertTransaction(
        {
          uuid: generateUuid(),
          deviceId,
          cashboxId: tx.cashboxId,
          transferId: transfer.id,
          chargeId: tx.chargeId,
          partnerId: tx.partnerId,
          transactionType: 'REVERSAL',
          direction: revDir,
          amount: tx.amount,
          description: `Transfer ${transfer.transferNumber} ${actionLabel}: ${reason}`,
          reversedTransactionId: tx.id,
          reversalReason: reason,
          createdBy: userId
        },
        trx
      );
    }

    // Compensating reversals for linked partner ledger transactions
    const pTxs = await this.partnerRepo.listTransactionsByTransferId(transfer.id, trx);
    const pReversedIds = new Set(
      pTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
    );
    for (const tx of pTxs) {
      if (tx.transactionType === 'REVERSAL' || pReversedIds.has(tx.id)) continue;
      await this.partnerRepo.insertTransaction(
        {
          uuid: generateUuid(),
          deviceId,
          partnerAccountId: tx.partnerAccountId,
          transferId: transfer.id,
          chargeId: tx.chargeId,
          transactionType: 'REVERSAL',
          direction: oppositeDirection(tx.direction),
          amount: tx.amount,
          description: `Transfer ${transfer.transferNumber} ${actionLabel}: ${reason}`,
          reversedTransactionId: tx.id,
          reversalReason: reason,
          createdBy: userId
        },
        trx
      );
    }
  }

  async transitionStatus(input: unknown): Promise<TransferDetailDto> {
    const user = this.session.requireCurrentUser();
    const parsed = transitionTransferStatusSchema.parse(input);

    if (parsed.targetStatusCode === 'RETURNED') {
      this.authz.requirePermission(user, 'TRANSFER_CANCEL');
    } else {
      this.authz.requirePermission(user, 'TRANSFER_EDIT');
    }

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'TRANSFER_TRANSITION_STATUS',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          const transfer = await this.transferRepo.findById(parsed.transferId, trx);
          if (!transfer) throw new AppError('TRANSFER_NOT_FOUND', 'Transfer not found');

          const currentCode = transfer.statusCode ?? '';
          const allowed = TRANSFER_ALLOWED_TRANSITIONS[currentCode] ?? [];
          if (!allowed.includes(parsed.targetStatusCode)) {
            throw new AppError(
              'INVALID_TRANSFER_STATE',
              `Cannot transition transfer from ${currentCode} to ${parsed.targetStatusCode}`
            );
          }

          const targetStatus = await this.refRepo.findTransferStatusByCode(parsed.targetStatusCode, trx);
          if (!targetStatus) throw new AppError('INTERNAL_ERROR', `Transfer status ${parsed.targetStatusCode} missing`);

          if (parsed.targetStatusCode === 'RETURNED') {
            await this.postCompensatingReversals(
              trx,
              transfer,
              parsed.reason ?? 'Transfer returned',
              'returned',
              user.id
            );
          }

          await this.transferRepo.updateStatus(transfer.id, targetStatus.id, trx);
          await this.transferRepo.insertStatusHistory(
            {
              transferId: transfer.id,
              statusId: targetStatus.id,
              notes:
                parsed.notes ??
                (parsed.targetStatusCode === 'RETURNED'
                  ? `Returned: ${parsed.reason}`
                  : `Transitioned from ${currentCode} to ${parsed.targetStatusCode}`),
              createdBy: user.id
            },
            trx
          );

          const updated = await this.transferRepo.findById(transfer.id, trx);
          if (!updated) throw new AppError('TRANSFER_NOT_FOUND', 'Transfer not found');

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'transfers',
            recordId: transfer.id,
            action: parsed.targetStatusCode === 'RETURNED' ? 'RETURN' : 'STATUS_CHANGE',
            oldValues: { statusCode: currentCode },
            newValues: {
              statusCode: parsed.targetStatusCode,
              reason: parsed.reason ?? null,
              notes: parsed.notes ?? null
            }
          });
          if (parsed.targetStatusCode === 'READY') {
            await this.notifyPermissions(trx, ['TRANSFER_DELIVER', 'TRANSFER_VIEW'], {
              title: 'Transfer Ready for Delivery',
              message: `Transfer ${updated.transferNumber} (${updated.destinationAmount}${updated.destinationCurrencyCode ? ` ${updated.destinationCurrencyCode}` : ''}) is ready for payout.`,
              transferId: updated.id
            });
          } else if (parsed.targetStatusCode === 'RETURNED') {
            await this.notifyPermissions(trx, ['TRANSFER_CANCEL', 'TRANSFER_VIEW'], {
              title: 'Transfer Returned',
              message: `Transfer ${updated.transferNumber} was returned: ${parsed.reason ?? ''}`.trim(),
              transferId: updated.id
            });
          }
          if (updated.uuid) {
            await this.syncOutbox.enqueue(trx, {
              entityTable: 'transfers',
              entityUuid: updated.uuid,
              operation: 'STATUS_CHANGE',
              payload: { statusCode: parsed.targetStatusCode, notes: parsed.notes ?? null, reason: parsed.reason ?? null }
            });
          }

          return this.loadDetail(transfer.id, trx, user.permissions);
        }
      );
    });
  }

  /**
   * Cancels a transfer WITHOUT deleting any row.
   * Writes compensating REVERSAL rows for all unreversed cashbox & partner ledger entries linked to this transfer.
   */
  async cancelTransfer(input: unknown): Promise<TransferDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'TRANSFER_CANCEL');
    const parsed = cancelTransferSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'TRANSFER_CANCEL',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          const transfer = await this.transferRepo.findById(parsed.transferId, trx);
          if (!transfer) throw new AppError('TRANSFER_NOT_FOUND', 'Transfer not found');

          const currentCode = transfer.statusCode ?? '';
          const allowed = TRANSFER_ALLOWED_TRANSITIONS[currentCode] ?? [];
          if (!allowed.includes('CANCELLED')) {
            throw new AppError(
              'INVALID_TRANSFER_STATE',
              `Transfer in status ${currentCode} cannot be cancelled`
            );
          }

          const cancelledStatus = await this.refRepo.findTransferStatusByCode('CANCELLED', trx);
          if (!cancelledStatus) throw new AppError('INTERNAL_ERROR', 'Transfer status CANCELLED missing');

          await this.postCompensatingReversals(trx, transfer, parsed.reason, 'cancelled', user.id);

          await this.transferRepo.updateStatus(transfer.id, cancelledStatus.id, trx);
          await this.transferRepo.insertStatusHistory(
            {
              transferId: transfer.id,
              statusId: cancelledStatus.id,
              notes: `Cancelled: ${parsed.reason}`,
              createdBy: user.id
            },
            trx
          );

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'transfers',
            recordId: transfer.id,
            action: 'CANCEL',
            oldValues: { statusCode: currentCode },
            newValues: { statusCode: 'CANCELLED', reason: parsed.reason }
          });
          await this.notifyPermissions(trx, ['TRANSFER_CANCEL', 'TRANSFER_VIEW'], {
            title: 'Transfer Cancelled',
            message: `Transfer ${transfer.transferNumber} was cancelled: ${parsed.reason}`,
            transferId: transfer.id
          });
          if (transfer.uuid) {
            await this.syncOutbox.enqueue(trx, {
              entityTable: 'transfers',
              entityUuid: transfer.uuid,
              operation: 'CANCEL',
              payload: { statusCode: 'CANCELLED', reason: parsed.reason },
              idempotencyKey: parsed.idempotencyKey
            });
          }

          return this.loadDetail(transfer.id, trx, user.permissions);
        }
      );
    });
  }

  async addCharge(input: unknown): Promise<TransferChargeDto> {
    const user = this.session.requireCurrentUser();
    const parsed = addTransferChargeSchema.parse(input);
    this.authz.requireAnyPermission(user, [
      parsed.chargeType === 'EXPENSE' ? 'EXPENSE_CREATE' : 'REVENUE_CREATE',
      'TRANSFER_EDIT'
    ]);

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'TRANSFER_ADD_CHARGE',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          const transfer = await this.transferRepo.findById(parsed.transferId, trx);
          if (!transfer) throw new AppError('TRANSFER_NOT_FOUND', 'Transfer not found');

          if (transfer.statusCode === 'CANCELLED' || transfer.statusCode === 'RETURNED') {
            throw new AppError(
              'INVALID_TRANSFER_STATE',
              `Cannot add charges to a ${transfer.statusCode} transfer`
            );
          }

          const category = await this.refRepo.findCategoryById(parsed.categoryId, trx);
          if (!category || !category.isActive) {
            throw new AppError('NOT_FOUND', 'Financial category not found or inactive');
          }
          if (category.categoryType !== parsed.chargeType) {
            throw new AppError('VALIDATION_ERROR', 'Charge type does not match financial category type');
          }

          const currency = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
          if (!currency || !currency.isActive) {
            throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
          }

          const amountStr = toPositiveStorageString(parsed.amount, currency.decimalPlaces, 'amount');
          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const chargeUuid = generateUuid();

          const chargeId = await this.transferRepo.insertCharge(
            {
              uuid: chargeUuid,
              deviceId,
              transferId: transfer.id,
              partnerId: parsed.partnerId ?? null,
              categoryId: parsed.categoryId,
              chargeType: parsed.chargeType,
              amount: amountStr,
              currencyId: parsed.currencyId,
              description: parsed.description ?? null,
              cashboxId: parsed.cashboxId ?? null,
              createdBy: user.id
            },
            trx
          );

          // Single-target paired movement (cashboxId XOR partnerId enforced by validator)
          if (parsed.cashboxId != null) {
            const cashbox = await this.cashboxRepo.findRawById(parsed.cashboxId, trx);
            if (!cashbox) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
            if (Number(cashbox.is_active) !== 1) throw new AppError('CASHBOX_INACTIVE', 'Cashbox is inactive');
            if (cashbox.currency_id !== parsed.currencyId) {
              throw new AppError('CURRENCY_MISMATCH', 'Cashbox currency must match charge currency');
            }
            const dir = parsed.chargeType === 'REVENUE' ? 'IN' : 'OUT';
            if (dir === 'OUT') {
              const dto = await this.cashboxRepo.hydrateDto(cashbox, trx);
              if (compareMoney(dto.currentBalance, amountStr) < 0) {
                throw new AppError('INSUFFICIENT_CASHBOX_BALANCE', 'Insufficient balance in cashbox for expense charge');
              }
            }
            await this.cashboxRepo.insertTransaction(
              {
                uuid: generateUuid(),
                deviceId,
                cashboxId: parsed.cashboxId,
                transferId: transfer.id,
                chargeId,
                partnerId: null,
                transactionType: parsed.chargeType,
                direction: dir,
                amount: amountStr,
                description: parsed.description ?? `Transfer charge (${transfer.transferNumber})`,
                createdBy: user.id
              },
              trx
            );
          }

          if (parsed.partnerId != null) {
            let acc = await this.partnerRepo.findAccountByPartnerAndCurrency(parsed.partnerId, parsed.currencyId, trx);
            if (!acc) {
              const accId = await this.partnerRepo.insertAccount(
                {
                  uuid: generateUuid(),
                  deviceId,
                  partnerId: parsed.partnerId,
                  currencyId: parsed.currencyId,
                  openingBalance: toStorageString(0, currency.decimalPlaces)
                },
                trx
              );
              acc = await this.partnerRepo.findAccountById(accId, trx);
            }
            if (acc) {
              await this.partnerRepo.insertTransaction(
                {
                  uuid: generateUuid(),
                  deviceId,
                  partnerAccountId: acc.id,
                  transferId: transfer.id,
                  chargeId,
                  transactionType: parsed.chargeType,
                  direction: parsed.chargeType === 'REVENUE' ? 'IN' : 'OUT',
                  amount: amountStr,
                  description: parsed.description ?? `Transfer charge (${transfer.transferNumber})`,
                  createdBy: user.id
                },
                trx
              );
            }
          }

          const charge = await this.transferRepo.findChargeById(chargeId, trx);
          if (!charge) throw new AppError('INTERNAL_ERROR', 'Failed to load transfer charge');

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'transfer_charges',
            recordId: chargeId,
            action: 'CREATE',
            newValues: charge
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'transfer_charges',
            entityUuid: chargeUuid,
            operation: 'CREATE',
            payload: charge as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return charge;
        }
      );
    });
  }

  async getTransferById(id: number): Promise<TransferDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, [
      'TRANSFER_VIEW',
      'TRANSFER_CREATE',
      'TRANSFER_EDIT',
      'TRANSFER_DELIVER',
      'TRANSFER_CANCEL'
    ]);
    return this.loadDetail(id, undefined, user.permissions);
  }

  async searchTransfers(input: unknown): Promise<PaginatedResult<TransferDto>> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, [
      'TRANSFER_VIEW',
      'TRANSFER_CREATE',
      'TRANSFER_EDIT',
      'TRANSFER_DELIVER',
      'TRANSFER_CANCEL'
    ]);
    const parsed = searchTransfersSchema.parse(input ?? {});
    return this.transferRepo.search(parsed);
  }

  private async loadDetail(
    transferId: number,
    trx?: Knex.Transaction,
    permissions: ReadonlyArray<string> = []
  ): Promise<TransferDetailDto> {
    const transfer = await this.transferRepo.findById(transferId, trx);
    if (!transfer) throw new AppError('TRANSFER_NOT_FOUND', 'Transfer not found');
    const [statusHistory, delivery, charges] = await Promise.all([
      this.transferRepo.getStatusHistory(transferId, trx),
      this.transferRepo.findDeliveryByTransferId(transferId, trx),
      this.transferRepo.listChargesByTransferId(transferId, trx)
    ]);

    const canSeePii =
      permissions.includes('CUSTOMER_VIEW') ||
      permissions.includes('CUSTOMER_EDIT') ||
      permissions.includes('TRANSFER_DELIVER');

    const safeDelivery =
      delivery && !canSeePii && delivery.verifiedNationalId
        ? { ...delivery, verifiedNationalId: maskSensitiveValue(delivery.verifiedNationalId) }
        : delivery;

    return { transfer, statusHistory, delivery: safeDelivery, charges };
  }
}
