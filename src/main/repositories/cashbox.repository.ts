import type { Knex } from 'knex';
import type {
  CashboxDto,
  CashboxTransactionDto,
  CashboxTransactionType,
  LedgerDirection
} from '../../shared/types/domain.types';
import { computeLedgerBalance } from '../utils/ledger';
import { extractInsertId, type DbOrTrx } from './base.repository';

interface CashboxRow {
  id: number;
  uuid: string | null;
  name: string;
  currency_id: number;
  opening_balance: string | number;
  is_active: number;
  created_at: string;
  currency_code?: string;
  decimal_places?: number;
}

interface CashboxTxRow {
  id: number;
  uuid: string | null;
  cashbox_id: number;
  transfer_id: number | null;
  charge_id: number | null;
  partner_id: number | null;
  transfer_group_id: string | null;
  transaction_type: CashboxTransactionType;
  direction: LedgerDirection;
  amount: string | number;
  description: string | null;
  reversed_transaction_id: number | null;
  reversal_reason: string | null;
  created_by: number | null;
  created_at: string;
}

const mapTx = (r: CashboxTxRow): CashboxTransactionDto => ({
  id: r.id,
  uuid: r.uuid,
  cashboxId: r.cashbox_id,
  transferId: r.transfer_id,
  chargeId: r.charge_id,
  partnerId: r.partner_id,
  transferGroupId: r.transfer_group_id ?? null,
  transactionType: r.transaction_type,
  direction: r.direction,
  amount: String(r.amount),
  description: r.description,
  reversedTransactionId: r.reversed_transaction_id,
  reversalReason: r.reversal_reason,
  createdBy: r.created_by,
  createdAt: String(r.created_at)
});

export class CashboxRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async findRawById(id: number, trx?: DbOrTrx): Promise<CashboxRow | undefined> {
    return this.conn(trx)<CashboxRow>('cashboxes')
      .leftJoin('currencies', 'cashboxes.currency_id', 'currencies.id')
      .where('cashboxes.id', id)
      .select(
        'cashboxes.*',
        'currencies.code as currency_code',
        'currencies.decimal_places as decimal_places'
      )
      .first();
  }

  async listRaw(includeInactive = false, trx?: DbOrTrx): Promise<CashboxRow[]> {
    const q = this.conn(trx)<CashboxRow>('cashboxes')
      .leftJoin('currencies', 'cashboxes.currency_id', 'currencies.id')
      .select(
        'cashboxes.*',
        'currencies.code as currency_code',
        'currencies.decimal_places as decimal_places'
      )
      .orderBy('cashboxes.name', 'asc');
    if (!includeInactive) q.where('cashboxes.is_active', 1);
    return q;
  }

  async insert(
    data: { uuid: string; deviceId: string | null; name: string; currencyId: number; openingBalance: string },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    const res = await this.conn(trx)('cashboxes')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        name: data.name,
        currency_id: data.currencyId,
        opening_balance: data.openingBalance,
        is_active: 1,
        sync_version: 1,
        created_at: nowIso
      })
      .returning('id');
    return extractInsertId(res);
  }

  async update(
    id: number,
    patch: { name?: string; is_active?: number; deleted_at?: string | null },
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('cashboxes').where({ id }).update(patch);
  }

  // Append-only cashbox transactions
  async insertTransaction(
    data: {
      uuid: string;
      deviceId: string | null;
      cashboxId: number;
      transferId?: number | null;
      chargeId?: number | null;
      partnerId?: number | null;
      transferGroupId?: string | null;
      transactionType: CashboxTransactionType;
      direction: LedgerDirection;
      amount: string;
      description?: string | null;
      reversedTransactionId?: number | null;
      reversalReason?: string | null;
      createdBy: number;
      createdAt?: string;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = data.createdAt ?? new Date().toISOString();
    const res = await this.conn(trx)('cashbox_transactions')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        cashbox_id: data.cashboxId,
        transfer_id: data.transferId ?? null,
        charge_id: data.chargeId ?? null,
        partner_id: data.partnerId ?? null,
        transfer_group_id: data.transferGroupId ?? null,
        transaction_type: data.transactionType,
        direction: data.direction,
        amount: data.amount,
        description: data.description ?? null,
        reversed_transaction_id: data.reversedTransactionId ?? null,
        reversal_reason: data.reversalReason ?? null,
        created_by: data.createdBy,
        sync_version: 1,
        created_at: nowIso
      })
      .returning('id');
    return extractInsertId(res);
  }

  async findTransactionById(id: number, trx?: DbOrTrx): Promise<CashboxTransactionDto | null> {
    const row = await this.conn(trx)<CashboxTxRow>('cashbox_transactions').where({ id }).first();
    return row ? mapTx(row) : null;
  }

  async findReversalForTransaction(originalTxId: number, trx?: DbOrTrx): Promise<CashboxTransactionDto | null> {
    const row = await this.conn(trx)<CashboxTxRow>('cashbox_transactions')
      .where({ reversed_transaction_id: originalTxId })
      .first();
    return row ? mapTx(row) : null;
  }

  async listTransactionsByTransferGroup(transferGroupId: string, trx?: DbOrTrx): Promise<CashboxTransactionDto[]> {
    const rows = await this.conn(trx)<CashboxTxRow>('cashbox_transactions')
      .where({ transfer_group_id: transferGroupId })
      .orderBy('id', 'asc');
    return rows.map(mapTx);
  }

  async listAllTransactions(trx?: DbOrTrx): Promise<CashboxTransactionDto[]> {
    const rows = await this.conn(trx)<CashboxTxRow>('cashbox_transactions')
      .orderBy('id', 'asc');
    return rows.map(mapTx);
  }

  async listTransactionsBeforeDate(
    cashboxId: number,
    beforeDateIso: string,
    trx?: DbOrTrx
  ): Promise<CashboxTransactionDto[]> {
    const rows = await this.conn(trx)<CashboxTxRow>('cashbox_transactions')
      .where({ cashbox_id: cashboxId })
      .andWhere('created_at', '<', beforeDateIso)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc');
    return rows.map(mapTx);
  }

  async listTransactionsByCashbox(
    cashboxId: number,
    filters?: { fromDate?: string; toDate?: string },
    trx?: DbOrTrx
  ): Promise<CashboxTransactionDto[]> {
    const q = this.conn(trx)<CashboxTxRow>('cashbox_transactions')
      .where({ cashbox_id: cashboxId })
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc');
    if (filters?.fromDate) q.where('created_at', '>=', filters.fromDate);
    if (filters?.toDate) q.where('created_at', '<=', filters.toDate);
    return (await q).map(mapTx);
  }

  async listTransactionsByTransferId(transferId: number, trx?: DbOrTrx): Promise<CashboxTransactionDto[]> {
    const rows = await this.conn(trx)<CashboxTxRow>('cashbox_transactions')
      .where({ transfer_id: transferId })
      .orderBy('id', 'asc');
    return rows.map(mapTx);
  }

  async hydrateDto(cashbox: CashboxRow, trx?: DbOrTrx): Promise<CashboxDto> {
    const txs = await this.listTransactionsByCashbox(cashbox.id, undefined, trx);
    const dp = Number(cashbox.decimal_places ?? 2);
    const summary = computeLedgerBalance(
      cashbox.opening_balance,
      txs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transactionType })),
      dp,
      'cashbox'
    );
    return {
      id: cashbox.id,
      uuid: cashbox.uuid,
      name: cashbox.name,
      currencyId: cashbox.currency_id,
      currencyCode: cashbox.currency_code,
      openingBalance: String(cashbox.opening_balance),
      currentBalance: summary.balance,
      isActive: Number(cashbox.is_active) === 1,
      createdAt: String(cashbox.created_at)
    };
  }
}
