import type { Knex } from 'knex';
import type {
  CurrencyDto,
  ExchangeRateDto,
  FinancialCategoryDto,
  StatusDto
} from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { extractInsertId, paginateQuery, type DbOrTrx } from './base.repository';

interface CurrencyRow {
  id: number;
  uuid: string | null;
  code: string;
  name: string;
  symbol: string | null;
  decimal_places: number;
  is_active: number;
  created_at: string;
}

interface ExchangeRateRow {
  id: number;
  uuid: string | null;
  from_currency_id: number;
  to_currency_id: number;
  rate: string | number;
  rate_type: string;
  effective_at: string;
  created_by: number | null;
  created_at: string;
}

interface CategoryRow {
  id: number;
  uuid: string | null;
  name: string;
  category_type: 'EXPENSE' | 'REVENUE';
  description: string | null;
  is_active: number;
}

interface StatusRow {
  id: number;
  code: string;
  name: string;
  sort_order: number;
}

const mapCurrency = (r: CurrencyRow): CurrencyDto => ({
  id: r.id,
  uuid: r.uuid,
  code: r.code,
  name: r.name,
  symbol: r.symbol,
  decimalPlaces: Number(r.decimal_places),
  isActive: Number(r.is_active) === 1,
  createdAt: String(r.created_at)
});

const mapRate = (r: ExchangeRateRow): ExchangeRateDto => ({
  id: r.id,
  uuid: r.uuid,
  fromCurrencyId: r.from_currency_id,
  toCurrencyId: r.to_currency_id,
  rate: String(r.rate),
  rateType: r.rate_type,
  effectiveAt: String(r.effective_at),
  createdBy: r.created_by,
  createdAt: String(r.created_at)
});

const mapCategory = (r: CategoryRow): FinancialCategoryDto => ({
  id: r.id,
  uuid: r.uuid,
  name: r.name,
  categoryType: r.category_type,
  description: r.description,
  isActive: Number(r.is_active) === 1
});

const mapStatus = (r: StatusRow): StatusDto => ({
  id: r.id,
  code: r.code,
  name: r.name,
  sortOrder: Number(r.sort_order)
});

export class ReferenceRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  // App settings
  async getSetting(key: string, trx?: DbOrTrx): Promise<string | null> {
    const row = await this.conn(trx)('app_settings').where({ key }).first<{ value: string }>();
    return row ? row.value : null;
  }

  async setSetting(key: string, value: string, description?: string, trx?: DbOrTrx): Promise<void> {
    const conn = this.conn(trx);
    const existing = await conn('app_settings').where({ key }).first();
    if (existing) {
      await conn('app_settings').where({ key }).update({
        value,
        ...(description !== undefined ? { description } : {}),
        updated_at: new Date().toISOString()
      });
    } else {
      await conn('app_settings').insert({
        key,
        value,
        description: description ?? null,
        updated_at: new Date().toISOString()
      });
    }
  }

  // Currencies
  async findCurrencyById(id: number, trx?: DbOrTrx): Promise<CurrencyDto | null> {
    const row = await this.conn(trx)<CurrencyRow>('currencies').where({ id }).first();
    return row ? mapCurrency(row) : null;
  }

  async findCurrencyByCode(code: string, trx?: DbOrTrx): Promise<CurrencyDto | null> {
    const row = await this.conn(trx)<CurrencyRow>('currencies').where({ code: code.toUpperCase() }).first();
    return row ? mapCurrency(row) : null;
  }

  async listCurrencies(includeInactive = false, trx?: DbOrTrx): Promise<CurrencyDto[]> {
    const q = this.conn(trx)<CurrencyRow>('currencies').orderBy('code', 'asc');
    if (!includeInactive) q.where({ is_active: 1 });
    return (await q).map(mapCurrency);
  }

  async isCurrencyInUse(currencyId: number, trx?: DbOrTrx): Promise<boolean> {
    const conn = this.conn(trx);
    const checks = [
      conn('cashboxes').where({ currency_id: currencyId }).first('id'),
      conn('partner_accounts').where({ currency_id: currencyId }).first('id'),
      conn('transfers').where('source_currency_id', currencyId).orWhere('destination_currency_id', currencyId).first('id'),
      conn('transfer_charges').where({ currency_id: currencyId }).first('id'),
      conn('transfer_deliveries').where({ delivery_fee_currency_id: currencyId }).first('id'),
      conn('shipments').where({ currency_id: currencyId }).first('id'),
      conn('invoices').where({ currency_id: currencyId }).first('id'),
      conn('exchange_rates').where('from_currency_id', currencyId).orWhere('to_currency_id', currencyId).first('id')
    ];
    const results = await Promise.all(checks);
    return results.some((r) => Boolean(r));
  }

  async insertCurrency(
    data: { uuid: string; deviceId: string | null; code: string; name: string; symbol: string | null; decimalPlaces: number },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('currencies')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        code: data.code.toUpperCase(),
        name: data.name,
        symbol: data.symbol,
        decimal_places: data.decimalPlaces,
        is_active: 1,
        sync_version: 1,
        created_at: new Date().toISOString()
      })
      .returning('id');
    return extractInsertId(res);
  }

  async updateCurrency(
    id: number,
    patch: { name?: string; symbol?: string | null; decimal_places?: number; is_active?: number; deleted_at?: string | null },
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('currencies').where({ id }).update(patch);
  }

  // Exchange Rates (append-only history)
  async insertExchangeRate(
    data: {
      uuid: string;
      deviceId: string | null;
      fromCurrencyId: number;
      toCurrencyId: number;
      rate: string;
      rateType: string;
      effectiveAt: string;
      createdBy: number;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('exchange_rates')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        from_currency_id: data.fromCurrencyId,
        to_currency_id: data.toCurrencyId,
        rate: data.rate,
        rate_type: data.rateType,
        effective_at: data.effectiveAt,
        created_by: data.createdBy,
        sync_version: 1,
        created_at: new Date().toISOString()
      })
      .returning('id');
    return extractInsertId(res);
  }

  async findExchangeRateById(id: number, trx?: DbOrTrx): Promise<ExchangeRateDto | null> {
    const row = await this.conn(trx)<ExchangeRateRow>('exchange_rates').where({ id }).first();
    return row ? mapRate(row) : null;
  }

  /**
   * Returns the latest rate that is already effective (effective_at <= asOfIso).
   * Future-dated rates are strictly ignored until their effective time arrives.
   */
  async findLatestExchangeRate(
    fromCurrencyId: number,
    toCurrencyId: number,
    rateType = 'STANDARD',
    trx?: DbOrTrx,
    asOfIso: string = new Date().toISOString()
  ): Promise<ExchangeRateDto | null> {
    const row = await this.conn(trx)<ExchangeRateRow>('exchange_rates')
      .where({
        from_currency_id: fromCurrencyId,
        to_currency_id: toCurrencyId,
        rate_type: rateType
      })
      .andWhere('effective_at', '<=', asOfIso)
      .orderBy('effective_at', 'desc')
      .orderBy('id', 'desc')
      .first();
    return row ? mapRate(row) : null;
  }

  async listExchangeRates(
    filters: { fromCurrencyId?: number | null; toCurrencyId?: number | null; page: number; pageSize: number },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<ExchangeRateDto>> {
    const q = this.conn(trx)('exchange_rates').orderBy('effective_at', 'desc').orderBy('id', 'desc');
    if (filters.fromCurrencyId) q.where('from_currency_id', filters.fromCurrencyId);
    if (filters.toCurrencyId) q.where('to_currency_id', filters.toCurrencyId);
    return paginateQuery<ExchangeRateRow, ExchangeRateDto>(q, filters.page, filters.pageSize, mapRate);
  }

  // Financial Categories
  async findCategoryById(id: number, trx?: DbOrTrx): Promise<FinancialCategoryDto | null> {
    const row = await this.conn(trx)<CategoryRow>('financial_categories').where({ id }).first();
    return row ? mapCategory(row) : null;
  }

  async listCategories(categoryType?: 'EXPENSE' | 'REVENUE', includeInactive = false, trx?: DbOrTrx): Promise<FinancialCategoryDto[]> {
    const q = this.conn(trx)<CategoryRow>('financial_categories').orderBy('name', 'asc');
    if (categoryType) q.where({ category_type: categoryType });
    if (!includeInactive) q.where({ is_active: 1 });
    return (await q).map(mapCategory);
  }

  async insertCategory(
    data: { uuid: string; deviceId: string | null; name: string; categoryType: 'EXPENSE' | 'REVENUE'; description: string | null },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('financial_categories')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        name: data.name,
        category_type: data.categoryType,
        description: data.description,
        is_active: 1,
        sync_version: 1
      })
      .returning('id');
    return extractInsertId(res);
  }

  async updateCategory(
    id: number,
    patch: { name?: string; description?: string | null; is_active?: number; deleted_at?: string | null },
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('financial_categories').where({ id }).update(patch);
  }

  // Statuses
  async listTransferStatuses(trx?: DbOrTrx): Promise<StatusDto[]> {
    const rows = await this.conn(trx)<StatusRow>('transfer_statuses').orderBy('sort_order', 'asc');
    return rows.map(mapStatus);
  }

  async findTransferStatusByCode(code: string, trx?: DbOrTrx): Promise<StatusDto | null> {
    const row = await this.conn(trx)<StatusRow>('transfer_statuses').where({ code }).first();
    return row ? mapStatus(row) : null;
  }

  async findTransferStatusById(id: number, trx?: DbOrTrx): Promise<StatusDto | null> {
    const row = await this.conn(trx)<StatusRow>('transfer_statuses').where({ id }).first();
    return row ? mapStatus(row) : null;
  }

  async listShipmentStatuses(trx?: DbOrTrx): Promise<StatusDto[]> {
    const rows = await this.conn(trx)<StatusRow>('shipment_statuses').orderBy('sort_order', 'asc');
    return rows.map(mapStatus);
  }

  async findShipmentStatusByCode(code: string, trx?: DbOrTrx): Promise<StatusDto | null> {
    const row = await this.conn(trx)<StatusRow>('shipment_statuses').where({ code }).first();
    return row ? mapStatus(row) : null;
  }

  async findShipmentStatusById(id: number, trx?: DbOrTrx): Promise<StatusDto | null> {
    const row = await this.conn(trx)<StatusRow>('shipment_statuses').where({ id }).first();
    return row ? mapStatus(row) : null;
  }
}
