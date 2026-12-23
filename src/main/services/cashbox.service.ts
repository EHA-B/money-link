import type { Knex } from 'knex';
import Decimal from 'decimal.js';
import { AppError } from '../../shared/errors';
import type { CashboxDto, CashboxTransactionDto } from '../../shared/types/domain.types';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { CashboxRepository } from '../repositories/cashbox.repository';
import { ReferenceRepository } from '../repositories/reference.repository';
import { runIdempotent } from '../utils/idempotency';
import { oppositeDirection, resolveCashboxDirection } from '../utils/ledger';
import { compareMoney, toDecimal, toStorageString } from '../utils/money';
import { generateUuid } from '../utils/uuid';
import {
  cashboxTransferSchema,
  createCashboxSchema,
  recordCashboxMovementSchema,
  reverseMovementSchema,
  statementFilterSchema,
  updateCashboxSchema
} from '../validators/finance.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';

export interface CashboxStatementDto {
  cashbox: CashboxDto;
  entries: CashboxTransactionDto[];
}

export class CashboxService {
  constructor(
    private readonly db: Knex,
    private readonly cashboxRepo: CashboxRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly syncOutbox: SyncOutboxService
  ) {}

  async createCashbox(input: unknown): Promise<CashboxDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SETTINGS_MANAGE');
    const parsed = createCashboxSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const currency = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
      if (!currency || !currency.isActive) {
        throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
      }

      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const openingStr = toStorageString(parsed.openingBalance, currency.decimalPlaces);

      const id = await this.cashboxRepo.insert(
        {
          uuid,
          deviceId,
          name: parsed.name,
          currencyId: parsed.currencyId,
          openingBalance: openingStr
        },
        trx
      );

      // Record opening balance row in append-only ledger for audit completeness
      if (compareMoney(openingStr, 0) > 0) {
        await this.cashboxRepo.insertTransaction(
          {
            uuid: generateUuid(),
            deviceId,
            cashboxId: id,
            transactionType: 'OPENING_BALANCE',
            direction: 'IN',
            amount: openingStr,
            description: 'Initial opening balance',
            createdBy: user.id
          },
          trx
        );
      }

      const raw = await this.cashboxRepo.findRawById(id, trx);
      if (!raw) throw new AppError('CASHBOX_NOT_FOUND', 'Failed to load created cashbox');
      const dto = await this.cashboxRepo.hydrateDto(raw, trx);

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'cashboxes',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      await this.syncOutbox.enqueue(trx, {
        entityTable: 'cashboxes',
        entityUuid: uuid,
        operation: 'CREATE',
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
    });
  }

  async updateCashbox(input: unknown): Promise<CashboxDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SETTINGS_MANAGE');
    const parsed = updateCashboxSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const oldRaw = await this.cashboxRepo.findRawById(parsed.id, trx);
      if (!oldRaw) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
      const oldDto = await this.cashboxRepo.hydrateDto(oldRaw, trx);

      await this.cashboxRepo.update(
        parsed.id,
        {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.isActive !== undefined
            ? { is_active: parsed.isActive ? 1 : 0, deleted_at: parsed.isActive ? null : new Date().toISOString() }
            : {})
        },
        trx
      );

      const newRaw = await this.cashboxRepo.findRawById(parsed.id, trx);
      if (!newRaw) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
      const newDto = await this.cashboxRepo.hydrateDto(newRaw, trx);

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'cashboxes',
        recordId: parsed.id,
        action: 'UPDATE',
        oldValues: oldDto,
        newValues: newDto
      });
      return newDto;
    });
  }

  async deactivateCashbox(id: number): Promise<CashboxDto> {
    return this.updateCashbox({ id, isActive: false });
  }

  async listCashboxes(includeInactive = false): Promise<CashboxDto[]> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'CASHBOX_VIEW');
    const rows = await this.cashboxRepo.listRaw(includeInactive);
    return Promise.all(rows.map((r) => this.cashboxRepo.hydrateDto(r)));
  }

  async getCashboxBalance(cashboxId: number): Promise<CashboxDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'CASHBOX_VIEW');
    const raw = await this.cashboxRepo.findRawById(cashboxId);
    if (!raw) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
    return this.cashboxRepo.hydrateDto(raw);
  }

  async recordMovement(input: unknown): Promise<{ transaction: CashboxTransactionDto; cashbox: CashboxDto }> {
    const user = this.session.requireCurrentUser();
    const parsed = recordCashboxMovementSchema.parse(input);

    if (parsed.transactionType === 'EXPENSE') {
      this.authz.requireAnyPermission(user, ['EXPENSE_CREATE', 'CASHBOX_TRANSACTION_CREATE']);
    } else if (parsed.transactionType === 'REVENUE') {
      this.authz.requireAnyPermission(user, ['REVENUE_CREATE', 'CASHBOX_TRANSACTION_CREATE']);
    } else {
      this.authz.requirePermission(user, 'CASHBOX_TRANSACTION_CREATE');
    }

    return withWriteTransaction(this.db, async (trx) => {
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'CASHBOX_RECORD_MOVEMENT',
          requestPayload: parsed
        },
        async () => {
          const raw = await this.cashboxRepo.findRawById(parsed.cashboxId, trx);
          if (!raw) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
          if (Number(raw.is_active) !== 1) throw new AppError('CASHBOX_INACTIVE', 'Cashbox is inactive');

          const dp = Number(raw.decimal_places ?? 2);
          const direction = resolveCashboxDirection(parsed.transactionType, parsed.direction);
          const amountStr = toStorageString(parsed.amount, dp);

          // Rule 38: Check balance inside the serialized write transaction before any outflow
          if (direction === 'OUT') {
            const current = await this.cashboxRepo.hydrateDto(raw, trx);
            if (compareMoney(current.currentBalance, amountStr) < 0) {
              throw new AppError('INSUFFICIENT_CASHBOX_BALANCE', 'Insufficient balance in cashbox', {
                available: current.currentBalance,
                required: amountStr
              });
            }
          }

          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const txUuid = generateUuid();
          const txId = await this.cashboxRepo.insertTransaction(
            {
              uuid: txUuid,
              deviceId,
              cashboxId: parsed.cashboxId,
              transactionType: parsed.transactionType,
              direction,
              amount: amountStr,
              description: parsed.description ?? null,
              createdBy: user.id
            },
            trx
          );

          const transaction = await this.cashboxRepo.findTransactionById(txId, trx);
          if (!transaction) throw new AppError('INTERNAL_ERROR', 'Failed to load created cashbox transaction');
          const cashbox = await this.cashboxRepo.hydrateDto(raw, trx);

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'cashbox_transactions',
            recordId: txId,
            action: parsed.transactionType,
            newValues: transaction
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'cashbox_transactions',
            entityUuid: txUuid,
            operation: 'CREATE',
            payload: transaction as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return { transaction, cashbox };
        }
      );
    });
  }

  async transferBetweenCashboxes(input: unknown): Promise<{
    outTransaction: CashboxTransactionDto;
    inTransaction: CashboxTransactionDto;
    fromCashbox: CashboxDto;
    toCashbox: CashboxDto;
  }> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'CASHBOX_TRANSACTION_CREATE');
    const parsed = cashboxTransferSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'CASHBOX_TRANSFER',
          requestPayload: parsed
        },
        async () => {
          const fromRaw = await this.cashboxRepo.findRawById(parsed.fromCashboxId, trx);
          const toRaw = await this.cashboxRepo.findRawById(parsed.toCashboxId, trx);
          if (!fromRaw || !toRaw) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
          if (Number(fromRaw.is_active) !== 1 || Number(toRaw.is_active) !== 1) {
            throw new AppError('CASHBOX_INACTIVE', 'Both cashboxes must be active');
          }
          if (fromRaw.currency_id !== toRaw.currency_id) {
            throw new AppError('CURRENCY_MISMATCH', 'Cashbox-to-cashbox transfer requires matching currencies');
          }

          const dp = Number(fromRaw.decimal_places ?? 2);
          const amountStr = toStorageString(parsed.amount, dp);
          const fromBefore = await this.cashboxRepo.hydrateDto(fromRaw, trx);
          if (compareMoney(fromBefore.currentBalance, amountStr) < 0) {
            throw new AppError('INSUFFICIENT_CASHBOX_BALANCE', 'Insufficient balance in source cashbox', {
              available: fromBefore.currentBalance,
              required: amountStr
            });
          }

          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const outUuid = generateUuid();
          const inUuid = generateUuid();
          const note = parsed.description ?? `Internal transfer ${fromRaw.name} -> ${toRaw.name}`;

          const outTxId = await this.cashboxRepo.insertTransaction(
            {
              uuid: outUuid,
              deviceId,
              cashboxId: parsed.fromCashboxId,
              transactionType: 'TRANSFER_OUT',
              direction: 'OUT',
              amount: amountStr,
              description: note,
              createdBy: user.id
            },
            trx
          );
          const inTxId = await this.cashboxRepo.insertTransaction(
            {
              uuid: inUuid,
              deviceId,
              cashboxId: parsed.toCashboxId,
              transactionType: 'TRANSFER_IN',
              direction: 'IN',
              amount: amountStr,
              description: note,
              createdBy: user.id
            },
            trx
          );

          const [outTransaction, inTransaction, fromCashbox, toCashbox] = await Promise.all([
            this.cashboxRepo.findTransactionById(outTxId, trx),
            this.cashboxRepo.findTransactionById(inTxId, trx),
            this.cashboxRepo.hydrateDto(fromRaw, trx),
            this.cashboxRepo.hydrateDto(toRaw, trx)
          ]);
          if (!outTransaction || !inTransaction) {
            throw new AppError('INTERNAL_ERROR', 'Failed to load internal transfer transactions');
          }

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'cashbox_transactions',
            recordId: outTxId,
            action: 'CASHBOX_TRANSFER_OUT',
            newValues: outTransaction
          });
          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'cashbox_transactions',
            recordId: inTxId,
            action: 'CASHBOX_TRANSFER_IN',
            newValues: inTransaction
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'cashbox_transactions',
            entityUuid: outUuid,
            operation: 'CREATE',
            payload: outTransaction as unknown as Record<string, unknown>
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'cashbox_transactions',
            entityUuid: inUuid,
            operation: 'CREATE',
            payload: inTransaction as unknown as Record<string, unknown>
          });

          return { outTransaction, inTransaction, fromCashbox, toCashbox };
        }
      );
    });
  }

  /**
   * Append-only reversal (Rule 8 & 9): never edits or deletes the original ledger row.
   */
  async reverseMovement(input: unknown): Promise<{ reversal: CashboxTransactionDto; cashbox: CashboxDto }> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'CASHBOX_TRANSACTION_CREATE');
    const parsed = reverseMovementSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'CASHBOX_REVERSE_MOVEMENT',
          requestPayload: parsed
        },
        async () => {
          const original = await this.cashboxRepo.findTransactionById(parsed.transactionId, trx);
          if (!original) throw new AppError('NOT_FOUND', 'Cashbox transaction not found');
          if (original.transactionType === 'REVERSAL') {
            throw new AppError('ALREADY_REVERSED', 'Cannot reverse a reversal transaction');
          }
          if (original.transactionType === 'OPENING_BALANCE') {
            throw new AppError('VALIDATION_ERROR', 'Opening balance cannot be reversed directly');
          }

          const existingReversal = await this.cashboxRepo.findReversalForTransaction(original.id, trx);
          if (existingReversal) {
            throw new AppError('ALREADY_REVERSED', 'This cashbox transaction has already been reversed');
          }

          const raw = await this.cashboxRepo.findRawById(original.cashboxId, trx);
          if (!raw) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');

          const revDirection = oppositeDirection(original.direction);
          if (revDirection === 'OUT') {
            const current = await this.cashboxRepo.hydrateDto(raw, trx);
            if (compareMoney(current.currentBalance, original.amount) < 0) {
              throw new AppError(
                'INSUFFICIENT_CASHBOX_BALANCE',
                'Insufficient cashbox balance to reverse this inflow'
              );
            }
          }

          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const revUuid = generateUuid();
          const revId = await this.cashboxRepo.insertTransaction(
            {
              uuid: revUuid,
              deviceId,
              cashboxId: original.cashboxId,
              transferId: original.transferId,
              chargeId: original.chargeId,
              partnerId: original.partnerId,
              transactionType: 'REVERSAL',
              direction: revDirection,
              amount: original.amount,
              description: `Reversal of TX #${original.id}: ${parsed.reason}`,
              reversedTransactionId: original.id,
              reversalReason: parsed.reason,
              createdBy: user.id
            },
            trx
          );

          const reversal = await this.cashboxRepo.findTransactionById(revId, trx);
          if (!reversal) throw new AppError('INTERNAL_ERROR', 'Failed to load reversal transaction');
          const cashbox = await this.cashboxRepo.hydrateDto(raw, trx);

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'cashbox_transactions',
            recordId: revId,
            action: 'REVERSAL',
            oldValues: original,
            newValues: reversal
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'cashbox_transactions',
            entityUuid: revUuid,
            operation: 'CREATE',
            payload: reversal as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return { reversal, cashbox };
        }
      );
    });
  }

  async getStatement(cashboxId: number, filtersInput?: unknown): Promise<CashboxStatementDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'CASHBOX_VIEW');
    const filters = statementFilterSchema.parse(filtersInput ?? {});

    const raw = await this.cashboxRepo.findRawById(cashboxId);
    if (!raw) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
    const dp = Number(raw.decimal_places ?? 2);
    const txs = await this.cashboxRepo.listTransactionsByCashbox(cashboxId, {
      fromDate: filters.fromDate,
      toDate: filters.toDate
    });

    let running = toDecimal(raw.opening_balance);
    const entries = txs.map((t) => {
      if (t.transactionType !== 'OPENING_BALANCE') {
        const amt = toDecimal(t.amount);
        running = t.direction === 'IN' ? running.plus(amt) : running.minus(amt);
      } else {
        running = new Decimal(t.amount);
      }
      return {
        ...t,
        runningBalance: toStorageString(running, dp)
      };
    });

    const cashbox = await this.cashboxRepo.hydrateDto(raw);
    return { cashbox, entries };
  }
}
