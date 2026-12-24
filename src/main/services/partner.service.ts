import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type {
  CashboxTransactionDto,
  ExternalPartnerDto,
  PartnerAccountDto,
  PartnerAccountTransactionDto,
  PartnerFeeRuleDto
} from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { CashboxRepository } from '../repositories/cashbox.repository';
import { PartnerRepository } from '../repositories/partner.repository';
import { ReferenceRepository } from '../repositories/reference.repository';
import { runIdempotent } from '../utils/idempotency';
import { computeLedgerBalance, oppositeDirection, resolvePartnerDirection } from '../utils/ledger';
import {
  compareMoney,
  MoneyDecimal,
  toDecimal,
  toNonNegativeStorageString,
  toPositiveStorageString,
  toStorageString
} from '../utils/money';
import { generateUuid } from '../utils/uuid';
import {
  createFeeRuleSchema,
  createPartnerSchema,
  listPartnersSchema,
  openPartnerAccountSchema,
  recordPartnerMovementSchema,
  reverseMovementSchema,
  statementFilterSchema,
  updatePartnerSchema
} from '../validators/finance.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';

export interface PartnerStatementDto {
  account: PartnerAccountDto;
  openingBalanceBeforeFromDate: string;
  entries: PartnerAccountTransactionDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export class PartnerService {
  constructor(
    private readonly db: Knex,
    private readonly partnerRepo: PartnerRepository,
    private readonly cashboxRepo: CashboxRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly syncOutbox: SyncOutboxService
  ) {}

  async createPartner(input: unknown): Promise<ExternalPartnerDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['PARTNER_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = createPartnerSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const id = await this.partnerRepo.insert(
        {
          uuid,
          deviceId,
          name: parsed.name,
          partnerType: parsed.partnerType,
          phone: parsed.phone ?? null,
          country: parsed.country ?? null,
          city: parsed.city ?? null,
          address: parsed.address ?? null,
          notes: parsed.notes ?? null
        },
        trx
      );
      const dto = await this.partnerRepo.findById(id, trx);
      if (!dto) throw new AppError('INTERNAL_ERROR', 'Failed to load created partner');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'external_partners',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      await this.syncOutbox.enqueue(trx, {
        entityTable: 'external_partners',
        entityUuid: uuid,
        operation: 'CREATE',
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
    });
  }

  async updatePartner(input: unknown): Promise<ExternalPartnerDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['PARTNER_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = updatePartnerSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const oldDto = await this.partnerRepo.findById(parsed.id, trx);
      if (!oldDto) throw new AppError('PARTNER_NOT_FOUND', 'Partner not found');

      await this.partnerRepo.update(
        parsed.id,
        {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.partnerType !== undefined ? { partner_type: parsed.partnerType } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
          ...(parsed.country !== undefined ? { country: parsed.country } : {}),
          ...(parsed.city !== undefined ? { city: parsed.city } : {}),
          ...(parsed.address !== undefined ? { address: parsed.address } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          ...(parsed.isActive !== undefined
            ? { is_active: parsed.isActive ? 1 : 0, deleted_at: parsed.isActive ? null : new Date().toISOString() }
            : {})
        },
        trx
      );
      const newDto = await this.partnerRepo.findById(parsed.id, trx);
      if (!newDto) throw new AppError('PARTNER_NOT_FOUND', 'Partner not found');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'external_partners',
        recordId: parsed.id,
        action: 'UPDATE',
        oldValues: oldDto,
        newValues: newDto
      });
      return newDto;
    });
  }

  async deactivatePartner(id: number): Promise<ExternalPartnerDto> {
    return this.updatePartner({ id, isActive: false });
  }

  async getPartnerById(id: number): Promise<ExternalPartnerDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'PARTNER_VIEW');
    const dto = await this.partnerRepo.findById(id);
    if (!dto) throw new AppError('PARTNER_NOT_FOUND', 'Partner not found');
    const summaryMap = await this.partnerRepo.getAccountsSummaryByPartnerIds([id]);
    return { ...dto, accountsSummary: summaryMap.get(id) ?? [] };
  }

  async listPartners(input: unknown): Promise<PaginatedResult<ExternalPartnerDto>> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'PARTNER_VIEW');
    const parsed = listPartnersSchema.parse(input ?? {});
    const pageResult = await this.partnerRepo.list(parsed);
    const partnerIds = pageResult.rows.map((p) => p.id);
    const canViewBalances = this.authz.hasPermission(user, 'PARTNER_BALANCE_VIEW');
    if (canViewBalances && partnerIds.length > 0) {
      const summaryMap = await this.partnerRepo.getAccountsSummaryByPartnerIds(partnerIds);
      return {
        ...pageResult,
        rows: pageResult.rows.map((p) => ({ ...p, accountsSummary: summaryMap.get(p.id) ?? [] }))
      };
    }
    return pageResult;
  }

  async openPartnerAccount(input: unknown): Promise<PartnerAccountDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['PARTNER_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = openPartnerAccountSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const partner = await this.partnerRepo.findById(parsed.partnerId, trx);
      if (!partner || !partner.isActive) {
        throw new AppError('PARTNER_NOT_FOUND', 'Partner not found or inactive');
      }
      const currency = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
      if (!currency || !currency.isActive) {
        throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
      }
      const existing = await this.partnerRepo.findAccountByPartnerAndCurrency(parsed.partnerId, parsed.currencyId, trx);
      if (existing) {
        throw new AppError('DUPLICATE_ENTRY', 'Partner already has an account in this currency');
      }

      const openingStr = toNonNegativeStorageString(parsed.openingBalance, currency.decimalPlaces, 'openingBalance');
      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const id = await this.partnerRepo.insertAccount(
        {
          uuid,
          deviceId,
          partnerId: parsed.partnerId,
          currencyId: parsed.currencyId,
          openingBalance: openingStr
        },
        trx
      );

      if (compareMoney(openingStr, 0) > 0) {
        await this.partnerRepo.insertTransaction(
          {
            uuid: generateUuid(),
            deviceId,
            partnerAccountId: id,
            transactionType: 'OPENING_BALANCE',
            direction: 'IN',
            amount: openingStr,
            description: 'Initial opening balance',
            createdBy: user.id
          },
          trx
        );
      }

      const raw = await this.partnerRepo.findAccountById(id, trx);
      if (!raw) throw new AppError('PARTNER_ACCOUNT_NOT_FOUND', 'Failed to load partner account');
      const dto = await this.partnerRepo.hydrateAccountDto(raw, trx);

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'partner_accounts',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      await this.syncOutbox.enqueue(trx, {
        entityTable: 'partner_accounts',
        entityUuid: uuid,
        operation: 'CREATE',
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
    });
  }

  /**
   * Records a partner ledger movement (and optional paired cashbox settlement in the same currency).
   * - Requires `PARTNER_MANAGE` unconditionally.
   * - When `cashboxId` is provided, ALSO requires `CASHBOX_TRANSACTION_CREATE` (AND, never OR).
   * - Links `linked_cashbox_transaction_id` so reversal always reverses BOTH sides atomically.
   * - Strictly isolated per (partner, currency).
   */
  async recordMovement(input: unknown): Promise<{
    transaction: PartnerAccountTransactionDto;
    account: PartnerAccountDto;
    cashboxTransaction?: CashboxTransactionDto;
  }> {
    const user = this.session.requireCurrentUser();
    const parsed = recordPartnerMovementSchema.parse(input);
    this.authz.requirePermission(user, 'PARTNER_MANAGE');
    if (parsed.cashboxId != null) {
      this.authz.requirePermission(user, 'CASHBOX_TRANSACTION_CREATE');
    }

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'PARTNER_RECORD_MOVEMENT',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          const accountRow = await this.partnerRepo.findAccountById(parsed.partnerAccountId, trx);
          if (!accountRow) {
            throw new AppError('PARTNER_ACCOUNT_NOT_FOUND', 'Partner account not found');
          }

          const dp = Number(accountRow.decimal_places ?? 2);
          const direction = resolvePartnerDirection(parsed.transactionType, parsed.direction);
          const amountStr = toPositiveStorageString(parsed.amount, dp, 'amount');
          const deviceId = await this.refRepo.getSetting('device_id', trx);

          let linkedCbTxId: number | null = null;
          let cashboxTransaction: CashboxTransactionDto | undefined;

          // Optional paired cashbox movement (atomic settlement!)
          if (parsed.cashboxId != null) {
            const cashboxRow = await this.cashboxRepo.findRawById(parsed.cashboxId, trx);
            if (!cashboxRow) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
            if (Number(cashboxRow.is_active) !== 1) throw new AppError('CASHBOX_INACTIVE', 'Cashbox is inactive');
            if (cashboxRow.currency_id !== accountRow.currency_id) {
              throw new AppError(
                'CURRENCY_MISMATCH',
                'Cashbox currency must match partner account currency'
              );
            }

            // Cash received from partner -> PARTNER_IN (cash enters our box) & partner credit IN
            // Cash sent to partner -> PARTNER_OUT (cash leaves our box) & partner debit OUT
            const cashboxDir = direction === 'IN' ? 'IN' : 'OUT';
            const cashboxTxType = cashboxDir === 'IN' ? 'PARTNER_IN' : 'PARTNER_OUT';

            if (cashboxDir === 'OUT') {
              const cashboxDto = await this.cashboxRepo.hydrateDto(cashboxRow, trx);
              if (compareMoney(cashboxDto.currentBalance, amountStr) < 0) {
                throw new AppError(
                  'INSUFFICIENT_CASHBOX_BALANCE',
                  'Insufficient balance in cashbox for partner settlement',
                  { available: cashboxDto.currentBalance, required: amountStr }
                );
              }
            }

            const cbUuid = generateUuid();
            linkedCbTxId = await this.cashboxRepo.insertTransaction(
              {
                uuid: cbUuid,
                deviceId,
                cashboxId: parsed.cashboxId,
                partnerId: accountRow.partner_id,
                transferId: parsed.transferId ?? null,
                transactionType: cashboxTxType,
                direction: cashboxDir,
                amount: amountStr,
                description: parsed.description ?? `Partner settlement #${accountRow.partner_id}`,
                createdBy: user.id
              },
              trx
            );
            cashboxTransaction = (await this.cashboxRepo.findTransactionById(linkedCbTxId, trx)) ?? undefined;

            await this.audit.record(trx, {
              userId: user.id,
              tableName: 'cashbox_transactions',
              recordId: linkedCbTxId,
              action: cashboxTxType,
              newValues: cashboxTransaction ?? { cashboxId: parsed.cashboxId, amount: amountStr, partnerId: accountRow.partner_id }
            });
            if (cashboxTransaction) {
              await this.syncOutbox.enqueue(trx, {
                entityTable: 'cashbox_transactions',
                entityUuid: cbUuid,
                operation: 'CREATE',
                payload: cashboxTransaction as unknown as Record<string, unknown>
              });
            }
          }

          const txUuid = generateUuid();
          const txId = await this.partnerRepo.insertTransaction(
            {
              uuid: txUuid,
              deviceId,
              partnerAccountId: parsed.partnerAccountId,
              transferId: parsed.transferId ?? null,
              linkedCashboxTransactionId: linkedCbTxId,
              transactionType: parsed.transactionType,
              direction,
              amount: amountStr,
              description: parsed.description ?? null,
              createdBy: user.id
            },
            trx
          );

          const transaction = await this.partnerRepo.findTransactionById(txId, trx);
          if (!transaction) throw new AppError('INTERNAL_ERROR', 'Failed to load partner transaction');
          const account = await this.partnerRepo.hydrateAccountDto(accountRow, trx);

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'partner_account_transactions',
            recordId: txId,
            action: parsed.transactionType,
            newValues: transaction
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'partner_account_transactions',
            entityUuid: txUuid,
            operation: 'CREATE',
            payload: transaction as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return { transaction, account, ...(cashboxTransaction ? { cashboxTransaction } : {}) };
        }
      );
    });
  }

  /**
   * Append-only reversal of a partner movement:
   * - Requires `PARTNER_MANAGE` unconditionally.
   * - Forbids standalone reversal of transfer/charge-linked entries.
   * - If linked to a cashbox settlement (`linkedCashboxTransactionId`), ALSO requires
   *   `CASHBOX_TRANSACTION_CREATE` and reverses BOTH partner and cashbox atomically!
   */
  async reverseMovement(input: unknown): Promise<{
    reversal: PartnerAccountTransactionDto;
    account: PartnerAccountDto;
    cashboxReversal?: CashboxTransactionDto;
  }> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'PARTNER_MANAGE');
    const parsed = reverseMovementSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'PARTNER_REVERSE_MOVEMENT',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          const original = await this.partnerRepo.findTransactionById(parsed.transactionId, trx);
          if (!original) throw new AppError('NOT_FOUND', 'Partner transaction not found');
          if (original.transactionType === 'REVERSAL') {
            throw new AppError('ALREADY_REVERSED', 'Cannot reverse a reversal transaction');
          }
          if (original.transactionType === 'OPENING_BALANCE') {
            throw new AppError('VALIDATION_ERROR', 'Opening balance cannot be reversed directly');
          }
          if (original.transferId != null || original.chargeId != null) {
            throw new AppError(
              'VALIDATION_ERROR',
              'Cannot reverse a partner entry linked to a transfer or charge directly; cancel/return the transfer instead'
            );
          }

          const existingReversal = await this.partnerRepo.findReversalForTransaction(original.id, trx);
          if (existingReversal) {
            throw new AppError('ALREADY_REVERSED', 'This partner transaction has already been reversed');
          }

          const accountRow = await this.partnerRepo.findAccountById(original.partnerAccountId, trx);
          if (!accountRow) throw new AppError('PARTNER_ACCOUNT_NOT_FOUND', 'Partner account not found');

          const deviceId = await this.refRepo.getSetting('device_id', trx);
          let cashboxReversal: CashboxTransactionDto | undefined;
          let linkedCbRevId: number | null = null;

          // Atomically reverse linked cashbox transaction when reversing a cash settlement
          if (original.linkedCashboxTransactionId != null) {
            this.authz.requirePermission(user, 'CASHBOX_TRANSACTION_CREATE');

            const cbOriginal = await this.cashboxRepo.findTransactionById(original.linkedCashboxTransactionId, trx);
            if (!cbOriginal) {
              throw new AppError('NOT_FOUND', 'Linked cashbox settlement transaction not found');
            }
            const existingCbRev = await this.cashboxRepo.findReversalForTransaction(cbOriginal.id, trx);
            if (existingCbRev) {
              throw new AppError('ALREADY_REVERSED', 'Linked cashbox settlement transaction has already been reversed');
            }

            const cbRevDir = oppositeDirection(cbOriginal.direction);
            const cbRaw = await this.cashboxRepo.findRawById(cbOriginal.cashboxId, trx);
            if (!cbRaw) throw new AppError('CASHBOX_NOT_FOUND', 'Linked cashbox not found');

            if (cbRevDir === 'OUT') {
              const cbDto = await this.cashboxRepo.hydrateDto(cbRaw, trx);
              if (compareMoney(cbDto.currentBalance, cbOriginal.amount) < 0) {
                throw new AppError(
                  'INSUFFICIENT_CASHBOX_BALANCE',
                  'Insufficient cashbox balance to reverse linked partner settlement',
                  { available: cbDto.currentBalance, required: cbOriginal.amount }
                );
              }
            }

            const cbRevUuid = generateUuid();
            linkedCbRevId = await this.cashboxRepo.insertTransaction(
              {
                uuid: cbRevUuid,
                deviceId,
                cashboxId: cbOriginal.cashboxId,
                partnerId: cbOriginal.partnerId,
                transferId: null,
                chargeId: null,
                transactionType: 'REVERSAL',
                direction: cbRevDir,
                amount: cbOriginal.amount,
                description: `Reversal of partner settlement CB TX #${cbOriginal.id}: ${parsed.reason}`,
                reversedTransactionId: cbOriginal.id,
                reversalReason: parsed.reason,
                createdBy: user.id
              },
              trx
            );
            cashboxReversal = (await this.cashboxRepo.findTransactionById(linkedCbRevId, trx)) ?? undefined;

            await this.audit.record(trx, {
              userId: user.id,
              tableName: 'cashbox_transactions',
              recordId: linkedCbRevId,
              action: 'REVERSAL',
              oldValues: cbOriginal,
              newValues: cashboxReversal
            });
            if (cashboxReversal) {
              await this.syncOutbox.enqueue(trx, {
                entityTable: 'cashbox_transactions',
                entityUuid: cbRevUuid,
                operation: 'CREATE',
                payload: cashboxReversal as unknown as Record<string, unknown>
              });
            }
          }

          const revUuid = generateUuid();
          const revId = await this.partnerRepo.insertTransaction(
            {
              uuid: revUuid,
              deviceId,
              partnerAccountId: original.partnerAccountId,
              transferId: null,
              chargeId: null,
              linkedCashboxTransactionId: linkedCbRevId,
              transactionType: 'REVERSAL',
              direction: oppositeDirection(original.direction),
              amount: original.amount,
              description: `Reversal of TX #${original.id}: ${parsed.reason}`,
              reversedTransactionId: original.id,
              reversalReason: parsed.reason,
              createdBy: user.id
            },
            trx
          );

          const reversal = await this.partnerRepo.findTransactionById(revId, trx);
          if (!reversal) throw new AppError('INTERNAL_ERROR', 'Failed to load reversal transaction');
          const account = await this.partnerRepo.hydrateAccountDto(accountRow, trx);

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'partner_account_transactions',
            recordId: revId,
            action: 'REVERSAL',
            oldValues: original,
            newValues: reversal
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'partner_account_transactions',
            entityUuid: revUuid,
            operation: 'CREATE',
            payload: reversal as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return { reversal, account, ...(cashboxReversal ? { cashboxReversal } : {}) };
        }
      );
    });
  }

  async getPartnerBalances(partnerId: number): Promise<PartnerAccountDto[]> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'PARTNER_BALANCE_VIEW');
    const partner = await this.partnerRepo.findById(partnerId);
    if (!partner) throw new AppError('PARTNER_NOT_FOUND', 'Partner not found');
    const accounts = await this.partnerRepo.listAccountsByPartner(partnerId);
    return Promise.all(accounts.map((a) => this.partnerRepo.hydrateAccountDto(a)));
  }

  async getPartnerStatement(partnerAccountId: number, filtersInput?: unknown): Promise<PartnerStatementDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'PARTNER_BALANCE_VIEW');
    const filters = statementFilterSchema.parse(filtersInput ?? {});

    const accountRow = await this.partnerRepo.findAccountById(partnerAccountId);
    if (!accountRow) throw new AppError('PARTNER_ACCOUNT_NOT_FOUND', 'Partner account not found');
    const dp = Number(accountRow.decimal_places ?? 2);

    const allTxs = await this.partnerRepo.listTransactionsByAccount(partnerAccountId);
    const hasOpeningRow = allTxs.some((t) => t.transactionType === 'OPENING_BALANCE');

    let openingBeforeFromDate: string;
    if (filters.fromDate) {
      const priorTxs = allTxs.filter((t) => t.createdAt < filters.fromDate!);
      if (priorTxs.length > 0) {
        openingBeforeFromDate = computeLedgerBalance(
          hasOpeningRow ? 0 : accountRow.opening_balance,
          priorTxs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transactionType })),
          dp,
          'partner'
        ).balance;
      } else {
        openingBeforeFromDate = hasOpeningRow ? toStorageString(0, dp) : toStorageString(accountRow.opening_balance, dp);
      }
    } else {
      openingBeforeFromDate = hasOpeningRow ? toStorageString(0, dp) : toStorageString(accountRow.opening_balance, dp);
    }

    const filteredTxs = allTxs.filter((t) => {
      if (filters.fromDate && t.createdAt < filters.fromDate) return false;
      if (filters.toDate && t.createdAt > filters.toDate) return false;
      return true;
    });

    let running = toDecimal(openingBeforeFromDate);
    const withRunning = filteredTxs.map((t) => {
      const amt = toDecimal(t.amount);
      running = t.direction === 'IN' ? running.plus(amt) : running.minus(amt);
      return {
        ...t,
        runningBalance: toStorageString(running.isZero() ? new MoneyDecimal(0) : running, dp)
      };
    });

    const sortDir = filters.sortDir === 'desc' ? -1 : 1;
    const sorted = [...withRunning].sort((a, b) => {
      switch (filters.sortBy) {
        case 'amount':
          return compareMoney(a.amount, b.amount) * sortDir;
        case 'id':
          return (a.id - b.id) * sortDir;
        case 'createdAt':
        default: {
          if (a.createdAt < b.createdAt) return -1 * sortDir;
          if (a.createdAt > b.createdAt) return 1 * sortDir;
          return (a.id - b.id) * sortDir;
        }
      }
    });

    const total = sorted.length;
    const safePage = Math.max(1, filters.page);
    const safePageSize = Math.min(200, Math.max(1, filters.pageSize));
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const offset = (safePage - 1) * safePageSize;
    const entries = sorted.slice(offset, offset + safePageSize);

    const account = await this.partnerRepo.hydrateAccountDto(accountRow);
    return {
      account,
      openingBalanceBeforeFromDate: openingBeforeFromDate,
      entries,
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages
    };
  }

  // Fee rules
  async createFeeRule(input: unknown): Promise<PartnerFeeRuleDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['PARTNER_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = createFeeRuleSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const partner = await this.partnerRepo.findById(parsed.partnerId, trx);
      if (!partner || !partner.isActive) {
        throw new AppError('PARTNER_NOT_FOUND', 'Partner not found or inactive');
      }
      if (parsed.currencyId != null) {
        const currency = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
        if (!currency || !currency.isActive) {
          throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
        }
      }

      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const id = await this.partnerRepo.insertFeeRule(
        {
          uuid,
          deviceId,
          partnerId: parsed.partnerId,
          feeType: parsed.feeType,
          calculationType: parsed.calculationType,
          percentage: parsed.percentage ?? null,
          fixedAmount: parsed.fixedAmount ?? null,
          currencyId: parsed.currencyId ?? null,
          minAmount: parsed.minAmount ?? null,
          maxAmount: parsed.maxAmount ?? null
        },
        trx
      );
      const dto = await this.partnerRepo.findFeeRuleById(id, trx);
      if (!dto) throw new AppError('INTERNAL_ERROR', 'Failed to load partner fee rule');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'partner_fee_rules',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      return dto;
    });
  }

  async deactivateFeeRule(id: number): Promise<PartnerFeeRuleDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['PARTNER_MANAGE', 'SETTINGS_MANAGE']);
    return withWriteTransaction(this.db, async (trx) => {
      const oldDto = await this.partnerRepo.findFeeRuleById(id, trx);
      if (!oldDto) throw new AppError('NOT_FOUND', 'Partner fee rule not found');
      await this.partnerRepo.deactivateFeeRule(id, trx);
      const newDto = await this.partnerRepo.findFeeRuleById(id, trx);
      if (!newDto) throw new AppError('NOT_FOUND', 'Partner fee rule not found');
      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'partner_fee_rules',
        recordId: id,
        action: 'DEACTIVATE',
        oldValues: oldDto,
        newValues: newDto
      });
      return newDto;
    });
  }

  async listFeeRules(partnerId: number, includeInactive = false): Promise<PartnerFeeRuleDto[]> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'PARTNER_VIEW');
    return this.partnerRepo.listFeeRules(partnerId, includeInactive);
  }
}
