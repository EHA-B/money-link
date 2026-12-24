import type { Knex } from 'knex';
import type {
  ExternalPartnerAccountSummaryDto,
  ExternalPartnerDto,
  FeeCalculationType,
  FeeType,
  LedgerDirection,
  PartnerAccountDto,
  PartnerAccountTransactionDto,
  PartnerFeeRuleDto,
  PartnerTransactionType,
  PartnerType
} from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { computeLedgerBalance } from '../utils/ledger';
import {
  applyAllowlistedSort,
  escapeLikePattern,
  extractInsertId,
  paginateQuery,
  type DbOrTrx
} from './base.repository';

interface PartnerRow {
  id: number;
  uuid: string | null;
  name: string;
  partner_type: PartnerType;
  phone: string | null;
  country: string | null;
  city: string | null;
  address: string | null;
  notes: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

interface PartnerAccountRow {
  id: number;
  uuid: string | null;
  partner_id: number;
  currency_id: number;
  opening_balance: string | number;
  created_at: string;
  currency_code?: string;
  decimal_places?: number;
}

interface PartnerTxRow {
  id: number;
  uuid: string | null;
  partner_account_id: number;
  transfer_id: number | null;
  charge_id: number | null;
  linked_cashbox_transaction_id: number | null;
  transaction_type: PartnerTransactionType;
  direction: LedgerDirection;
  amount: string | number;
  description: string | null;
  reversed_transaction_id: number | null;
  reversal_reason: string | null;
  created_by: number | null;
  created_at: string;
}

interface PartnerFeeRuleRow {
  id: number;
  uuid: string | null;
  partner_id: number;
  fee_type: FeeType;
  calculation_type: FeeCalculationType;
  percentage: string | number | null;
  fixed_amount: string | number | null;
  currency_id: number | null;
  min_amount: string | number | null;
  max_amount: string | number | null;
  is_active: number;
  created_at: string;
}

const SORT_COLUMNS: Readonly<Record<string, string>> = {
  id: 'id',
  name: 'name',
  createdAt: 'created_at'
};

const mapPartner = (r: PartnerRow): ExternalPartnerDto => ({
  id: r.id,
  uuid: r.uuid,
  name: r.name,
  partnerType: r.partner_type,
  phone: r.phone,
  country: r.country,
  city: r.city,
  address: r.address,
  notes: r.notes,
  isActive: Number(r.is_active) === 1,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at)
});

const mapTx = (r: PartnerTxRow): PartnerAccountTransactionDto => ({
  id: r.id,
  uuid: r.uuid,
  partnerAccountId: r.partner_account_id,
  transferId: r.transfer_id,
  chargeId: r.charge_id,
  linkedCashboxTransactionId: r.linked_cashbox_transaction_id ?? null,
  transactionType: r.transaction_type,
  direction: r.direction,
  amount: String(r.amount),
  description: r.description,
  reversedTransactionId: r.reversed_transaction_id,
  reversalReason: r.reversal_reason,
  createdBy: r.created_by,
  createdAt: String(r.created_at)
});

const mapFeeRule = (r: PartnerFeeRuleRow): PartnerFeeRuleDto => ({
  id: r.id,
  uuid: r.uuid,
  partnerId: r.partner_id,
  feeType: r.fee_type,
  calculationType: r.calculation_type,
  percentage: r.percentage != null ? String(r.percentage) : null,
  fixedAmount: r.fixed_amount != null ? String(r.fixed_amount) : null,
  currencyId: r.currency_id,
  minAmount: r.min_amount != null ? String(r.min_amount) : null,
  maxAmount: r.max_amount != null ? String(r.max_amount) : null,
  isActive: Number(r.is_active) === 1,
  createdAt: String(r.created_at)
});

export class PartnerRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async findById(id: number, trx?: DbOrTrx): Promise<ExternalPartnerDto | null> {
    const row = await this.conn(trx)<PartnerRow>('external_partners').where({ id }).first();
    return row ? mapPartner(row) : null;
  }

  async insert(
    data: {
      uuid: string;
      deviceId: string | null;
      name: string;
      partnerType: PartnerType;
      phone: string | null;
      country: string | null;
      city: string | null;
      address: string | null;
      notes: string | null;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    const res = await this.conn(trx)('external_partners')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        name: data.name,
        partner_type: data.partnerType,
        phone: data.phone,
        country: data.country,
        city: data.city,
        address: data.address,
        notes: data.notes,
        is_active: 1,
        sync_version: 1,
        created_at: nowIso,
        updated_at: nowIso
      })
      .returning('id');
    return extractInsertId(res);
  }

  async update(
    id: number,
    patch: {
      name?: string;
      partner_type?: PartnerType;
      phone?: string | null;
      country?: string | null;
      city?: string | null;
      address?: string | null;
      notes?: string | null;
      is_active?: number;
      deleted_at?: string | null;
    },
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('external_partners')
      .where({ id })
      .update({
        ...patch,
        updated_at: new Date().toISOString()
      });
  }

  async list(
    filters: {
      query?: string;
      partnerType?: PartnerType;
      includeInactive: boolean;
      page: number;
      pageSize: number;
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
    },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<ExternalPartnerDto>> {
    const q = this.conn(trx)('external_partners');
    if (!filters.includeInactive) q.where('is_active', 1);
    if (filters.partnerType) q.where('partner_type', filters.partnerType);
    if (filters.query) {
      const pattern = `%${escapeLikePattern(filters.query)}%`;
      q.andWhere((sub) => {
        sub
          .whereRaw("name LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("phone LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("city LIKE ? ESCAPE '\\'", [pattern]);
      });
    }
    applyAllowlistedSort(q, filters.sortBy, filters.sortDir, SORT_COLUMNS, 'name', 'asc');
    return paginateQuery<PartnerRow, ExternalPartnerDto>(q, filters.page, filters.pageSize, mapPartner);
  }

  async getAccountsSummaryByPartnerIds(
    partnerIds: number[],
    trx?: DbOrTrx
  ): Promise<Map<number, ExternalPartnerAccountSummaryDto[]>> {
    const result = new Map<number, ExternalPartnerAccountSummaryDto[]>();
    if (partnerIds.length === 0) return result;

    const accounts = await this.conn(trx)<PartnerAccountRow>('partner_accounts')
      .leftJoin('currencies', 'partner_accounts.currency_id', 'currencies.id')
      .whereIn('partner_accounts.partner_id', partnerIds)
      .select(
        'partner_accounts.*',
        'currencies.code as currency_code',
        'currencies.decimal_places as decimal_places'
      )
      .orderBy('currencies.code', 'asc');

    if (accounts.length === 0) return result;

    const accountIds = accounts.map((a) => a.id);
    const txRows = await this.conn(trx)<PartnerTxRow>('partner_account_transactions')
      .whereIn('partner_account_id', accountIds)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc');

    const txByAccount = new Map<number, PartnerTxRow[]>();
    for (const tx of txRows) {
      const list = txByAccount.get(tx.partner_account_id) ?? [];
      list.push(tx);
      txByAccount.set(tx.partner_account_id, list);
    }

    for (const acc of accounts) {
      const dp = Number(acc.decimal_places ?? 2);
      const txs = txByAccount.get(acc.id) ?? [];
      const summary = computeLedgerBalance(
        acc.opening_balance,
        txs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transaction_type })),
        dp,
        'partner'
      );
      const arr = result.get(acc.partner_id) ?? [];
      arr.push({
        accountId: acc.id,
        currencyId: acc.currency_id,
        currencyCode: acc.currency_code,
        currentBalance: summary.balance
      });
      result.set(acc.partner_id, arr);
    }

    return result;
  }

  // Partner Accounts
  async findAccountById(id: number, trx?: DbOrTrx): Promise<PartnerAccountRow | undefined> {
    return this.conn(trx)<PartnerAccountRow>('partner_accounts')
      .leftJoin('currencies', 'partner_accounts.currency_id', 'currencies.id')
      .where('partner_accounts.id', id)
      .select(
        'partner_accounts.*',
        'currencies.code as currency_code',
        'currencies.decimal_places as decimal_places'
      )
      .first();
  }

  async findAccountByPartnerAndCurrency(
    partnerId: number,
    currencyId: number,
    trx?: DbOrTrx
  ): Promise<PartnerAccountRow | undefined> {
    return this.conn(trx)<PartnerAccountRow>('partner_accounts')
      .leftJoin('currencies', 'partner_accounts.currency_id', 'currencies.id')
      .where({ 'partner_accounts.partner_id': partnerId, 'partner_accounts.currency_id': currencyId })
      .select(
        'partner_accounts.*',
        'currencies.code as currency_code',
        'currencies.decimal_places as decimal_places'
      )
      .first();
  }

  async listAccountsByPartner(partnerId: number, trx?: DbOrTrx): Promise<PartnerAccountRow[]> {
    return this.conn(trx)<PartnerAccountRow>('partner_accounts')
      .leftJoin('currencies', 'partner_accounts.currency_id', 'currencies.id')
      .where('partner_accounts.partner_id', partnerId)
      .select(
        'partner_accounts.*',
        'currencies.code as currency_code',
        'currencies.decimal_places as decimal_places'
      )
      .orderBy('currencies.code', 'asc');
  }

  async listAllAccounts(trx?: DbOrTrx): Promise<PartnerAccountRow[]> {
    return this.conn(trx)<PartnerAccountRow>('partner_accounts')
      .leftJoin('currencies', 'partner_accounts.currency_id', 'currencies.id')
      .select(
        'partner_accounts.*',
        'currencies.code as currency_code',
        'currencies.decimal_places as decimal_places'
      )
      .orderBy('partner_accounts.id', 'asc');
  }

  async insertAccount(
    data: { uuid: string; deviceId: string | null; partnerId: number; currencyId: number; openingBalance: string },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    const res = await this.conn(trx)('partner_accounts')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        partner_id: data.partnerId,
        currency_id: data.currencyId,
        opening_balance: data.openingBalance,
        sync_version: 1,
        created_at: nowIso
      })
      .returning('id');
    return extractInsertId(res);
  }

  // Append-only ledger transactions
  async insertTransaction(
    data: {
      uuid: string;
      deviceId: string | null;
      partnerAccountId: number;
      transferId?: number | null;
      chargeId?: number | null;
      linkedCashboxTransactionId?: number | null;
      transactionType: PartnerTransactionType;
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
    const res = await this.conn(trx)('partner_account_transactions')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        partner_account_id: data.partnerAccountId,
        transfer_id: data.transferId ?? null,
        charge_id: data.chargeId ?? null,
        linked_cashbox_transaction_id: data.linkedCashboxTransactionId ?? null,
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

  async findTransactionById(id: number, trx?: DbOrTrx): Promise<PartnerAccountTransactionDto | null> {
    const row = await this.conn(trx)<PartnerTxRow>('partner_account_transactions').where({ id }).first();
    return row ? mapTx(row) : null;
  }

  async findReversalForTransaction(originalTxId: number, trx?: DbOrTrx): Promise<PartnerAccountTransactionDto | null> {
    const row = await this.conn(trx)<PartnerTxRow>('partner_account_transactions')
      .where({ reversed_transaction_id: originalTxId })
      .first();
    return row ? mapTx(row) : null;
  }

  async listAllTransactions(trx?: DbOrTrx): Promise<PartnerAccountTransactionDto[]> {
    const rows = await this.conn(trx)<PartnerTxRow>('partner_account_transactions')
      .orderBy('id', 'asc');
    return rows.map(mapTx);
  }

  async listTransactionsBeforeDate(
    partnerAccountId: number,
    beforeDateIso: string,
    trx?: DbOrTrx
  ): Promise<PartnerAccountTransactionDto[]> {
    const rows = await this.conn(trx)<PartnerTxRow>('partner_account_transactions')
      .where({ partner_account_id: partnerAccountId })
      .andWhere('created_at', '<', beforeDateIso)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc');
    return rows.map(mapTx);
  }

  async listTransactionsByAccount(
    partnerAccountId: number,
    filters?: { fromDate?: string; toDate?: string },
    trx?: DbOrTrx
  ): Promise<PartnerAccountTransactionDto[]> {
    const q = this.conn(trx)<PartnerTxRow>('partner_account_transactions')
      .where({ partner_account_id: partnerAccountId })
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc');
    if (filters?.fromDate) q.where('created_at', '>=', filters.fromDate);
    if (filters?.toDate) q.where('created_at', '<=', filters.toDate);
    return (await q).map(mapTx);
  }

  async listTransactionsByTransferId(transferId: number, trx?: DbOrTrx): Promise<PartnerAccountTransactionDto[]> {
    const rows = await this.conn(trx)<PartnerTxRow>('partner_account_transactions')
      .where({ transfer_id: transferId })
      .orderBy('id', 'asc');
    return rows.map(mapTx);
  }

  async hydrateAccountDto(account: PartnerAccountRow, trx?: DbOrTrx): Promise<PartnerAccountDto> {
    const txs = await this.listTransactionsByAccount(account.id, undefined, trx);
    const dp = Number(account.decimal_places ?? 2);
    const summary = computeLedgerBalance(
      account.opening_balance,
      txs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transactionType })),
      dp,
      'partner'
    );
    return {
      id: account.id,
      uuid: account.uuid,
      partnerId: account.partner_id,
      currencyId: account.currency_id,
      currencyCode: account.currency_code,
      openingBalance: String(account.opening_balance),
      currentBalance: summary.balance,
      createdAt: String(account.created_at)
    };
  }

  // Fee rules
  async insertFeeRule(
    data: {
      uuid: string;
      deviceId: string | null;
      partnerId: number;
      feeType: FeeType;
      calculationType: FeeCalculationType;
      percentage: string | null;
      fixedAmount: string | null;
      currencyId: number | null;
      minAmount: string | null;
      maxAmount: string | null;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    const res = await this.conn(trx)('partner_fee_rules')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        partner_id: data.partnerId,
        fee_type: data.feeType,
        calculation_type: data.calculationType,
        percentage: data.percentage,
        fixed_amount: data.fixedAmount,
        currency_id: data.currencyId,
        min_amount: data.minAmount,
        max_amount: data.maxAmount,
        is_active: 1,
        sync_version: 1,
        created_at: nowIso
      })
      .returning('id');
    return extractInsertId(res);
  }

  async findFeeRuleById(id: number, trx?: DbOrTrx): Promise<PartnerFeeRuleDto | null> {
    const row = await this.conn(trx)<PartnerFeeRuleRow>('partner_fee_rules').where({ id }).first();
    return row ? mapFeeRule(row) : null;
  }

  async listFeeRules(partnerId: number, includeInactive = false, trx?: DbOrTrx): Promise<PartnerFeeRuleDto[]> {
    const q = this.conn(trx)<PartnerFeeRuleRow>('partner_fee_rules')
      .where({ partner_id: partnerId })
      .orderBy('id', 'desc');
    if (!includeInactive) q.where({ is_active: 1 });
    return (await q).map(mapFeeRule);
  }

  async deactivateFeeRule(id: number, trx?: DbOrTrx): Promise<void> {
    await this.conn(trx)('partner_fee_rules')
      .where({ id })
      .update({ is_active: 0, deleted_at: new Date().toISOString() });
  }
}
