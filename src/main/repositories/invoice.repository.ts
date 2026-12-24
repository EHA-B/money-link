import type { Knex } from 'knex';
import type { InvoiceDto, InvoiceItemDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import {
  applyAllowlistedSort,
  escapeLikePattern,
  extractInsertId,
  paginateQuery,
  type DbOrTrx
} from './base.repository';

interface InvoiceRow {
  id: number;
  uuid: string | null;
  invoice_number: string;
  customer_id: number | null;
  customer_name?: string | null;
  transfer_id: number | null;
  shipment_id: number | null;
  invoice_date: string;
  subtotal: string | number;
  discount: string | number;
  total: string | number;
  currency_id: number;
  currency_code?: string | null;
  decimal_places?: number;
  status: string;
  created_by: number | null;
  created_at: string;
}

interface InvoiceItemRow {
  id: number;
  invoice_id: number;
  description: string;
  quantity: string | number;
  unit_price: string | number;
  amount: string | number;
}

const SORT_COLUMNS: Readonly<Record<string, string>> = {
  id: 'invoices.id',
  createdAt: 'invoices.created_at',
  invoiceNumber: 'invoices.invoice_number',
  total: 'invoices.total'
};

const NUMERIC_SORT_COLUMNS = new Set(['invoices.total']);

const mapInvoice = (r: InvoiceRow): InvoiceDto => ({
  id: r.id,
  uuid: r.uuid,
  invoiceNumber: r.invoice_number,
  customerId: r.customer_id,
  customerName: r.customer_name ?? null,
  transferId: r.transfer_id,
  shipmentId: r.shipment_id,
  invoiceDate: String(r.invoice_date),
  subtotal: String(r.subtotal),
  discount: String(r.discount),
  total: String(r.total),
  currencyId: r.currency_id,
  currencyCode: r.currency_code ?? null,
  status: r.status,
  createdBy: r.created_by,
  createdAt: String(r.created_at)
});

export class InvoiceRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  private baseJoinedQuery(trx?: DbOrTrx) {
    return this.conn(trx)('invoices')
      .leftJoin('customers as c', 'invoices.customer_id', 'c.id')
      .leftJoin('currencies as cur', 'invoices.currency_id', 'cur.id')
      .select(
        'invoices.*',
        'c.full_name as customer_name',
        'cur.code as currency_code',
        'cur.decimal_places as decimal_places'
      );
  }

  async findById(id: number, includeItems = true, trx?: DbOrTrx): Promise<InvoiceDto | null> {
    const row = (await this.baseJoinedQuery(trx)
      .where('invoices.id', id)
      .first()) as InvoiceRow | undefined;
    if (!row) return null;
    const dto = mapInvoice(row);
    if (includeItems) {
      const items = await this.conn(trx)<InvoiceItemRow>('invoice_items')
        .where({ invoice_id: id })
        .orderBy('id', 'asc');
      dto.items = items.map((i): InvoiceItemDto => ({
        id: i.id,
        invoiceId: i.invoice_id,
        description: i.description,
        quantity: String(i.quantity),
        unitPrice: String(i.unit_price),
        amount: String(i.amount)
      }));
    }
    return dto;
  }

  async listAllWithItemsForReconciliation(trx?: DbOrTrx): Promise<Array<InvoiceDto & { decimalPlaces: number }>> {
    const rows = (await this.baseJoinedQuery(trx).orderBy('invoices.id', 'asc')) as InvoiceRow[];
    if (rows.length === 0) return [];
    const itemRows = await this.conn(trx)<InvoiceItemRow>('invoice_items').orderBy('id', 'asc');
    const byInvoice = new Map<number, InvoiceItemDto[]>();
    for (const i of itemRows) {
      const list = byInvoice.get(i.invoice_id) ?? [];
      list.push({
        id: i.id,
        invoiceId: i.invoice_id,
        description: i.description,
        quantity: String(i.quantity),
        unitPrice: String(i.unit_price),
        amount: String(i.amount)
      });
      byInvoice.set(i.invoice_id, list);
    }
    return rows.map((r) => ({
      ...mapInvoice(r),
      decimalPlaces: Number(r.decimal_places ?? 2),
      items: byInvoice.get(r.id) ?? []
    }));
  }

  async insert(
    data: {
      uuid: string;
      deviceId: string | null;
      invoiceNumber: string;
      customerId: number | null;
      transferId: number | null;
      shipmentId: number | null;
      subtotal: string;
      discount: string;
      total: string;
      currencyId: number;
      createdBy: number;
    },
    items: Array<{ description: string; quantity: string; unitPrice: string; amount: string }>,
    trx?: DbOrTrx
  ): Promise<number> {
    const conn = this.conn(trx);
    const nowIso = new Date().toISOString();
    const res = await conn('invoices')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        invoice_number: data.invoiceNumber,
        customer_id: data.customerId,
        transfer_id: data.transferId,
        shipment_id: data.shipmentId,
        invoice_date: nowIso,
        subtotal: data.subtotal,
        discount: data.discount,
        total: data.total,
        currency_id: data.currencyId,
        status: 'ISSUED',
        created_by: data.createdBy,
        sync_version: 1,
        created_at: nowIso
      })
      .returning('id');
    const invoiceId = extractInsertId(res);

    for (const item of items) {
      await conn('invoice_items').insert({
        invoice_id: invoiceId,
        description: item.description,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        amount: item.amount
      });
    }

    return invoiceId;
  }

  async updateStatus(invoiceId: number, status: string, trx?: DbOrTrx): Promise<void> {
    await this.conn(trx)('invoices').where({ id: invoiceId }).update({ status });
  }

  async search(
    filters: {
      query?: string;
      invoiceNumber?: string;
      status?: string;
      customerId?: number | null;
      page: number;
      pageSize: number;
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
    },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<InvoiceDto>> {
    const q = this.baseJoinedQuery(trx);
    if (filters.query) {
      const pattern = `%${escapeLikePattern(filters.query)}%`;
      q.andWhere((sub) => {
        sub
          .whereRaw("invoices.invoice_number LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("c.full_name LIKE ? ESCAPE '\\'", [pattern]);
      });
    }
    if (filters.invoiceNumber) {
      const pattern = `%${escapeLikePattern(filters.invoiceNumber)}%`;
      q.whereRaw("invoices.invoice_number LIKE ? ESCAPE '\\'", [pattern]);
    }
    if (filters.status) q.where('invoices.status', filters.status);
    if (filters.customerId) q.where('invoices.customer_id', filters.customerId);
    applyAllowlistedSort(
      q,
      filters.sortBy,
      filters.sortDir,
      SORT_COLUMNS,
      'invoices.created_at',
      'desc',
      NUMERIC_SORT_COLUMNS
    );
    return paginateQuery<InvoiceRow, InvoiceDto>(q, filters.page, filters.pageSize, mapInvoice);
  }
}
