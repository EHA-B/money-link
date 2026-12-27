import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type { TransferDetailDto } from '../../shared/types/domain.types';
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
import { compareMoney, subMoney, toNonNegativeStorageString, toStorageString } from '../utils/money';
import { generateUuid } from '../utils/uuid';
import { deliverTransferSchema } from '../validators/operations.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';
import { TRANSFER_ALLOWED_TRANSITIONS } from './transfer.service';

export class DeliveryService {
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

  /**
   * Atomic transfer delivery:
   * - `delivered_by` is ALWAYS taken from the authenticated main-process session.
   * - Receiver customer MUST match the transfer's designated receiver (when set).
   * - Exactly ONE payout source is allowed (`cashboxId` XOR `deliveryPartnerId`).
   * - Respects `feePaidBy` matrix accurately without charging partners for receiver/sender/center fees.
   * - Consistent partner ledger sign: partner paying out on our behalf is CREDITED (`RECEIVED_FROM_PARTNER` IN).
   */
  async deliverTransfer(input: unknown): Promise<TransferDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'TRANSFER_DELIVER');
    const parsed = deliverTransferSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'TRANSFER_DELIVER',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          // 1. Load transfer & verify state machine allows DELIVERED
          const transfer = await this.transferRepo.findById(parsed.transferId, trx);
          if (!transfer) throw new AppError('TRANSFER_NOT_FOUND', 'Transfer not found');

          const currentCode = transfer.statusCode ?? '';
          if (currentCode === 'DELIVERED') {
            throw new AppError('TRANSFER_ALREADY_DELIVERED', 'Transfer has already been delivered');
          }
          const allowed = TRANSFER_ALLOWED_TRANSITIONS[currentCode] ?? [];
          if (!allowed.includes('DELIVERED')) {
            throw new AppError(
              'INVALID_TRANSFER_STATE',
              `Transfer must be READY before delivery (current status: ${currentCode})`
            );
          }

          // 2. Enforce designated receiver match
          if (transfer.receiverCustomerId != null && parsed.receiverCustomerId !== transfer.receiverCustomerId) {
            throw new AppError(
              'VALIDATION_ERROR',
              'Receiver customer does not match the transfer designated receiver'
            );
          }

          // 3. Guard against duplicate delivery rows
          const existingDelivery = await this.transferRepo.findDeliveryByTransferId(transfer.id, trx);
          if (existingDelivery) {
            throw new AppError('TRANSFER_ALREADY_DELIVERED', 'Transfer already has a delivery record');
          }

          // 4. Verify receiver & optional delivery partner
          const receiver = await this.customerRepo.findById(parsed.receiverCustomerId, trx);
          if (!receiver || !receiver.isActive) {
            throw new AppError('CUSTOMER_NOT_FOUND', 'Receiver customer not found or inactive');
          }
          if (parsed.deliveryPartnerId != null) {
            const partner = await this.partnerRepo.findById(parsed.deliveryPartnerId, trx);
            if (!partner || !partner.isActive) {
              throw new AppError('PARTNER_NOT_FOUND', 'Delivery partner not found or inactive');
            }
          }

          const destCurr = await this.refRepo.findCurrencyById(transfer.destinationCurrencyId, trx);
          if (!destCurr) throw new AppError('CURRENCY_NOT_FOUND', 'Destination currency not found');

          const feeCurrId = parsed.deliveryFeeCurrencyId ?? null;
          let feeDecimals = destCurr.decimalPlaces;
          if (feeCurrId != null) {
            const feeCurr = await this.refRepo.findCurrencyById(feeCurrId, trx);
            if (!feeCurr || !feeCurr.isActive) {
              throw new AppError('CURRENCY_NOT_FOUND', 'Delivery fee currency not found or inactive');
            }
            feeDecimals = feeCurr.decimalPlaces;
          }

          const transferAmountStr = toStorageString(transfer.destinationAmount, destCurr.decimalPlaces);
          const deliveryFeeStr = toNonNegativeStorageString(parsed.deliveryFee, feeDecimals, 'deliveryFee');

          const sameCurrencyFee = feeCurrId === transfer.destinationCurrencyId;
          if (sameCurrencyFee && compareMoney(deliveryFeeStr, transferAmountStr) > 0) {
            throw new AppError(
              'VALIDATION_ERROR',
              'deliveryFee cannot exceed transfer destinationAmount'
            );
          }

          const amountDeliveredStr = parsed.amountDelivered != null
            ? toNonNegativeStorageString(parsed.amountDelivered, destCurr.decimalPlaces, 'amountDelivered')
            : transferAmountStr;

          const expectedNet = sameCurrencyFee
            ? toStorageString(subMoney(transferAmountStr, deliveryFeeStr, destCurr.decimalPlaces), destCurr.decimalPlaces)
            : null;

          const matchesFull = compareMoney(amountDeliveredStr, transferAmountStr) === 0;
          const matchesNet =
            parsed.feePaidBy === 'RECEIVER' &&
            expectedNet !== null &&
            compareMoney(amountDeliveredStr, expectedNet) === 0;

          if (!matchesFull && !matchesNet) {
            throw new AppError(
              'VALIDATION_ERROR',
              'amountDelivered must equal destinationAmount (or destinationAmount - deliveryFee when feePaidBy is RECEIVER in the same currency)',
              {
                destinationAmount: transferAmountStr,
                amountDelivered: amountDeliveredStr,
                deliveryFee: deliveryFeeStr,
                feePaidBy: parsed.feePaidBy
              }
            );
          }

          const deliveredStatus = await this.refRepo.findTransferStatusByCode('DELIVERED', trx);
          if (!deliveredStatus) throw new AppError('INTERNAL_ERROR', 'Transfer status DELIVERED missing');

          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const deliveryUuid = generateUuid();
          const now = new Date().toISOString();

          // 5. Insert transfer_deliveries (deliveredBy strictly from session)
          const deliveryId = await this.transferRepo.insertDelivery(
            {
              uuid: deliveryUuid,
              deviceId,
              transferId: transfer.id,
              deliveryPartnerId: parsed.deliveryPartnerId ?? null,
              receiverCustomerId: parsed.receiverCustomerId,
              transferAmount: transferAmountStr,
              deliveryFee: deliveryFeeStr,
              deliveryFeeCurrencyId: feeCurrId,
              feePaidBy: parsed.feePaidBy,
              amountDelivered: amountDeliveredStr,
              verifiedName: parsed.verifiedName ?? receiver.fullName,
              verifiedPhone: parsed.verifiedPhone ?? receiver.phone,
              verifiedNationalId: parsed.verifiedNationalId ?? receiver.nationalId,
              deliveredAt: now,
              deliveredBy: user.id,
              notes: parsed.notes ?? null
            },
            trx
          );

          // 6. Single payout source: either cashbox OR delivery partner (XOR enforced by validator)
          if (parsed.cashboxId != null) {
            const cashbox = await this.cashboxRepo.findRawById(parsed.cashboxId, trx);
            if (!cashbox) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
            if (Number(cashbox.is_active) !== 1) throw new AppError('CASHBOX_INACTIVE', 'Cashbox is inactive');
            if (cashbox.currency_id !== transfer.destinationCurrencyId) {
              throw new AppError('CURRENCY_MISMATCH', 'Payout cashbox currency must match destination currency');
            }
            const cbDto = await this.cashboxRepo.hydrateDto(cashbox, trx);
            if (compareMoney(cbDto.currentBalance, amountDeliveredStr) < 0) {
              throw new AppError(
                'INSUFFICIENT_CASHBOX_BALANCE',
                'Insufficient balance in cashbox to deliver transfer',
                { available: cbDto.currentBalance, required: amountDeliveredStr }
              );
            }
            await this.cashboxRepo.insertTransaction(
              {
                uuid: generateUuid(),
                deviceId,
                cashboxId: parsed.cashboxId,
                transferId: transfer.id,
                partnerId: null,
                transactionType: 'TRANSFER_OUT',
                direction: 'OUT',
                amount: amountDeliveredStr,
                description: `Transfer payout ${transfer.transferNumber}`,
                createdBy: user.id
              },
              trx
            );

            // If receiver paid the delivery fee separately in cash (same currency), record revenue in cashbox
            if (
              compareMoney(deliveryFeeStr, 0) > 0 &&
              parsed.feePaidBy === 'RECEIVER' &&
              sameCurrencyFee &&
              matchesFull
            ) {
              await this.cashboxRepo.insertTransaction(
                {
                  uuid: generateUuid(),
                  deviceId,
                  cashboxId: parsed.cashboxId,
                  transferId: transfer.id,
                  partnerId: null,
                  transactionType: 'REVENUE',
                  direction: 'IN',
                  amount: deliveryFeeStr,
                  description: `Delivery fee paid by receiver for ${transfer.transferNumber}`,
                  createdBy: user.id
                },
                trx
              );
            }
          }

          if (parsed.deliveryPartnerId != null) {
            let acc = await this.partnerRepo.findAccountByPartnerAndCurrency(
              parsed.deliveryPartnerId,
              transfer.destinationCurrencyId,
              trx
            );
            if (!acc) {
              const accId = await this.partnerRepo.insertAccount(
                {
                  uuid: generateUuid(),
                  deviceId,
                  partnerId: parsed.deliveryPartnerId,
                  currencyId: transfer.destinationCurrencyId,
                  openingBalance: toStorageString(0, destCurr.decimalPlaces)
                },
                trx
              );
              acc = await this.partnerRepo.findAccountById(accId, trx);
            }
            if (!acc) throw new AppError('PARTNER_ACCOUNT_NOT_FOUND', 'Unable to resolve delivery partner account');

            // Partner paid out cash on our behalf -> we OWE the partner (credit IN)
            await this.partnerRepo.insertTransaction(
              {
                uuid: generateUuid(),
                deviceId,
                partnerAccountId: acc.id,
                transferId: transfer.id,
                transactionType: 'RECEIVED_FROM_PARTNER',
                direction: 'IN',
                amount: amountDeliveredStr,
                description: `Delivery payout credit for ${transfer.transferNumber}`,
                createdBy: user.id
              },
              trx
            );

            // Apply feePaidBy matrix accurately:
            // - PARTNER: partner bears the delivery fee -> EXPENSE (OUT) on partner account
            // - CENTER / SENDER: we owe the partner the delivery commission -> REVENUE (IN) on partner account
            // - RECEIVER: receiver pays directly (or netted from payout) -> do NOT debit partner
            if (compareMoney(deliveryFeeStr, 0) > 0 && feeCurrId != null && parsed.feePaidBy !== 'RECEIVER') {
              let feeAcc = await this.partnerRepo.findAccountByPartnerAndCurrency(
                parsed.deliveryPartnerId,
                feeCurrId,
                trx
              );
              if (!feeAcc) {
                const feeAccId = await this.partnerRepo.insertAccount(
                  {
                    uuid: generateUuid(),
                    deviceId,
                    partnerId: parsed.deliveryPartnerId,
                    currencyId: feeCurrId,
                    openingBalance: toStorageString(0, feeDecimals)
                  },
                  trx
                );
                feeAcc = await this.partnerRepo.findAccountById(feeAccId, trx);
              }
              if (feeAcc) {
                const isPartnerBorne = parsed.feePaidBy === 'PARTNER';
                await this.partnerRepo.insertTransaction(
                  {
                    uuid: generateUuid(),
                    deviceId,
                    partnerAccountId: feeAcc.id,
                    transferId: transfer.id,
                    transactionType: isPartnerBorne ? 'EXPENSE' : 'REVENUE',
                    direction: isPartnerBorne ? 'OUT' : 'IN',
                    amount: deliveryFeeStr,
                    description: `Delivery commission (${parsed.feePaidBy}) for ${transfer.transferNumber}`,
                    createdBy: user.id
                  },
                  trx
                );
              }
            }
          }

          // 7. Update transfer status + history
          await this.transferRepo.updateStatus(transfer.id, deliveredStatus.id, trx);
          await this.transferRepo.insertStatusHistory(
            {
              transferId: transfer.id,
              statusId: deliveredStatus.id,
              notes: parsed.notes ?? 'Transfer delivered to receiver',
              createdBy: user.id
            },
            trx
          );

          const delivery = await this.transferRepo.findDeliveryByTransferId(transfer.id, trx);
          if (!delivery) throw new AppError('INTERNAL_ERROR', 'Failed to load created delivery');

          // 8. Audit + sync outbox (masks national ID & phone inside audit service)
          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'transfer_deliveries',
            recordId: deliveryId,
            action: 'DELIVER',
            newValues: delivery
          });
          if (this.notificationRepo && this.userRepo) {
            const recipientIds = await this.userRepo.listActiveUserIdsByPermissions(
              ['TRANSFER_VIEW', 'TRANSFER_DELIVER'],
              trx
            );
            for (const recipientId of recipientIds) {
              await this.notificationRepo.insert(
                {
                  userId: recipientId,
                  title: 'Transfer Delivered',
                  message: `Transfer ${transfer.transferNumber} (${amountDeliveredStr}) was delivered to ${delivery.verifiedName ?? receiver.fullName}.`,
                  notificationType: 'TRANSFER',
                  transferId: transfer.id
                },
                trx
              );
            }
          }
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'transfer_deliveries',
            entityUuid: deliveryUuid,
            operation: 'CREATE',
            payload: delivery as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          const updatedTransfer = await this.transferRepo.findById(transfer.id, trx);
          if (!updatedTransfer) throw new AppError('TRANSFER_NOT_FOUND', 'Transfer not found');
          const [statusHistory, charges] = await Promise.all([
            this.transferRepo.getStatusHistory(transfer.id, trx),
            this.transferRepo.listChargesByTransferId(transfer.id, trx)
          ]);

          return {
            transfer: updatedTransfer,
            statusHistory,
            delivery,
            charges
          };
        }
      );
    });
  }
}
