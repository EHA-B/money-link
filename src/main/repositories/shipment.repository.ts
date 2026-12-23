import type { Knex } from 'knex';
import type { ShipmentDto, ShipmentStatusHistoryDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { applyAllowlistedSort, extractInsertId, paginateQuery, type DbOrTrx } from './base.repository';

interface ShipmentRow {
  id: number;
  uuid: string | null;
  tracking_number: string;
  sender_customer_id: number | null;
  sender_partner_id: number | null;
  receiver_customer_id: number | null;
  external_partner_id: number | null;
  origin: string | null;
  destination: string | null;
  description: string | null;
  weight: string | number | null;
  quantity: number;
  shipping_fee: string | number;
  currency_id: number | null;
  status_id: number;
  status_code?: string;
  transfer_id: number | null;
  notes: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

interface ShipmentHistoryRow {
  id: number;
  shipment_id: number;
  status_id: number;
  status_code?: string;
  location: string | null;
  notes: string | null;
  created_by: number | null;
  created_at: string;
}

const SORT_COLUMNS: Readonly<Record<string, string>> = {
  id: 'shipments.id',
  createdAt: 'shipments.created_at',
  trackingNumber: 'shipments.tracking_number'
};

const mapShipment = (r: ShipmentRow): ShipmentDto => ({
  id: r.id,
  uuid: r.uuid,
  trackingNumber: r.tracking_number,
  senderCustomerId: r.sender_customer_id,
  senderPartnerId: r.sender_partner_id,
  receiverCustomerId: r.receiver_customer_id,
  externalPartnerId: r.external_partner_id,
  origin: r.origin,
  destination: r.destination,
  description: r.description,
  weight: r.weight != null ? String(r.weight) : null,
  quantity: Number(r.quantity),
  shippingFee: String(r.shipping_fee),
  currencyId: r.currency_id,
  statusId: r.status_id,
  statusCode: r.status_code,
  transferId: r.transfer_id,
  notes: r.notes,
  createdBy: r.created_by,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at)
});

export class ShipmentRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async findById(id: number, trx?: DbOrTrx): Promise<ShipmentDto | null> {
    const row = await this.conn(trx)<ShipmentRow>('shipments')
      .leftJoin('shipment_statuses', 'shipments.status_id', 'shipment_statuses.id')
      .where('shipments.id', id)
      .select('shipments.*', 'shipment_statuses.code as status_code')
      .first();
    return row ? mapShipment(row) : null;
  }

  async insert(
    data: {
      uuid: string;
      deviceId: string | null;
      trackingNumber: string;
      senderCustomerId: number | null;
      senderPartnerId: number | null;
      receiverCustomerId: number | null;
      externalPartnerId: number | null;
      origin: string | null;
      destination: string | null;
      description: string | null;
      weight: string | null;
      quantity: number;
      shippingFee: string;
      currencyId: number | null;
      statusId: number;
      transferId: number | null;
      notes: string | null;
      createdBy: number;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('shipments')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        tracking_number: data.trackingNumber,
        sender_customer_id: data.senderCustomerId,
        sender_partner_id: data.senderPartnerId,
        receiver_customer_id: data.receiverCustomerId,
        external_partner_id: data.externalPartnerId,
        origin: data.origin,
        destination: data.destination,
        description: data.description,
        weight: data.weight,
        quantity: data.quantity,
        shipping_fee: data.shippingFee,
        currency_id: data.currencyId,
        status_id: data.statusId,
        transfer_id: data.transferId,
        notes: data.notes,
        created_by: data.createdBy,
        sync_version: 1
      })
      .returning('id');
    return extractInsertId(res);
  }

  async updateStatus(shipmentId: number, statusId: number, trx?: DbOrTrx): Promise<void> {
    await this.conn(trx)('shipments')
      .where({ id: shipmentId })
      .update({
        status_id: statusId,
        updated_at: new Date().toISOString()
      });
  }

  async insertStatusHistory(
    data: { shipmentId: number; statusId: number; location: string | null; notes: string | null; createdBy: number },
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('shipment_status_history').insert({
      shipment_id: data.shipmentId,
      status_id: data.statusId,
      location: data.location,
      notes: data.notes,
      created_by: data.createdBy
    });
  }

  async getStatusHistory(shipmentId: number, trx?: DbOrTrx): Promise<ShipmentStatusHistoryDto[]> {
    const rows = await this.conn(trx)<ShipmentHistoryRow>('shipment_status_history')
      .leftJoin('shipment_statuses', 'shipment_status_history.status_id', 'shipment_statuses.id')
      .where('shipment_status_history.shipment_id', shipmentId)
      .select('shipment_status_history.*', 'shipment_statuses.code as status_code')
      .orderBy('shipment_status_history.created_at', 'asc')
      .orderBy('shipment_status_history.id', 'asc');
    return rows.map((r) => ({
      id: r.id,
      shipmentId: r.shipment_id,
      statusId: r.status_id,
      statusCode: r.status_code,
      location: r.location,
      notes: r.notes,
      createdBy: r.created_by,
      createdAt: String(r.created_at)
    }));
  }

  async search(
    filters: { trackingNumber?: string; statusCode?: string; page: number; pageSize: number; sortBy?: string; sortDir?: 'asc' | 'desc' },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<ShipmentDto>> {
    const q = this.conn(trx)('shipments')
      .leftJoin('shipment_statuses', 'shipments.status_id', 'shipment_statuses.id')
      .select('shipments.*', 'shipment_statuses.code as status_code');
    if (filters.trackingNumber) q.where('shipments.tracking_number', 'like', `%${filters.trackingNumber}%`);
    if (filters.statusCode) q.where('shipment_statuses.code', filters.statusCode);
    applyAllowlistedSort(q, filters.sortBy, filters.sortDir, SORT_COLUMNS, 'shipments.created_at', 'desc');
    return paginateQuery<ShipmentRow, ShipmentDto>(q, filters.page, filters.pageSize, mapShipment);
  }
}
