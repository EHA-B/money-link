import type { Knex } from 'knex';
import type { InvoiceDto, InvoiceItemDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { applyAllowlistedSort, extractInsertId, paginateQuery, type DbOrTrx } from './base.repository';

interface InvoiceRow {
  id: number;
  uuid: string | null;
  invoice_number: string;
  customer_id: number | null;
  transfer_id: number | null;
  shipment_id: number | null;
  invoice_date: string;
  subtotal: string | number;
  discount: string | number;
  total: string | number;
  currency_id: number;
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
  id: 'id',
  createdAt: 'created_at',
  invoiceNumber: 'invoice_number',
  total: 'total'
};

const mapInvoice = (r: InvoiceRow): InvoiceDto => ({
  id: r.id,
  uuid: r.uuid,
  invoiceNumber: r.invoice_number,
  customerId: r.customer_id,
  transferId: r.transfer_id,
  shipmentId: r.shipment_id,
  invoiceDate: String(r.invoice_date),
  subtotal: String(r.subtotal),
  discount: String(r.discount),
  total: String(r.total),
  currencyId: r.currency_id,
  status: r.status,
  createdBy: r.created_by,
  createdAt: String(r.created_at)
});

export class InvoiceRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async findById(id: number, includeItems = true, trx?: DbOrTrx): Promise<InvoiceDto | null> {
    const row = await this.conn(trx)<InvoiceRow>('invoices').where({ id }).first();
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
    const res = await conn('invoices')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        invoice_number: data.invoiceNumber,
        customer_id: data.customerId,
        transfer_id: data.transferId,
        shipment_id: data.shipmentId,
        subtotal: data.subtotal,
        discount: data.discount,
        total: data.total,
        currency_id: data.currencyId,
        status: 'ISSUED',
        created_by: data.createdBy,
        sync_version: 1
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
    filters: { invoiceNumber?: string; status?: string; customerId?: number | null; page: number; pageSize: number; sortBy?: string; sortDir?: 'asc' | 'desc' },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<InvoiceDto>> {
    const q = this.conn(trx)('invoices');
    if (filters.invoiceNumber) q.where('invoice_number', 'like', `%${filters.invoiceNumber}%`);
    if (filters.status) q.where('status', filters.status);
    if (filters.customerId) q.where('customer_id', filters.customerId);
    applyAllowlistedSort(q, filters.sortBy, filters.sortDir, SORT_COLUMNS, 'created_at', 'desc');
    return paginateQuery<InvoiceRow, InvoiceDto>(q, filters.page, filters.pageSize, mapInvoice);
  }
}
