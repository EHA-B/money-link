import type { Knex } from 'knex';
import type {
  CategoryType,
  FeePaidBy,
  TransferChargeDto,
  TransferDeliveryDto,
  TransferDto,
  TransferStatusHistoryDto,
  TransferType
} from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import {
  applyAllowlistedSort,
  escapeLikePattern,
  extractInsertId,
  paginateQuery,
  type DbOrTrx
} from './base.repository';

interface TransferRow {
  id: number;
  uuid: string | null;
  transfer_number: string;
  transfer_type: TransferType;
  sender_customer_id: number | null;
  sender_partner_id: number | null;
  on_behalf_of_customer_id: number | null;
  receiver_customer_id: number | null;
  sender_customer_name?: string | null;
  sender_partner_name?: string | null;
  receiver_customer_name?: string | null;
  source_currency_id: number;
  destination_currency_id: number;
  source_currency_code?: string | null;
  destination_currency_code?: string | null;
  source_amount: string | number;
  exchange_rate: string | number;
  destination_amount: string | number;
  fee_amount: string | number;
  status_id: number;
  status_code?: string;
  notes: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

interface StatusHistoryRow {
  id: number;
  transfer_id: number;
  status_id: number;
  status_code?: string;
  notes: string | null;
  created_by: number | null;
  created_at: string;
}

interface DeliveryRow {
  id: number;
  uuid: string | null;
  transfer_id: number;
  delivery_partner_id: number | null;
  receiver_customer_id: number;
  transfer_amount: string | number;
  delivery_fee: string | number;
  delivery_fee_currency_id: number | null;
  fee_paid_by: FeePaidBy;
  amount_delivered: string | number;
  verified_name: string | null;
  verified_phone: string | null;
  verified_national_id: string | null;
  delivered_at: string | null;
  delivered_by: number | null;
  notes: string | null;
  created_at: string;
}

interface ChargeRow {
  id: number;
  uuid: string | null;
  transfer_id: number;
  partner_id: number | null;
  category_id: number;
  charge_type: CategoryType;
  amount: string | number;
  currency_id: number;
  description: string | null;
  cashbox_id: number | null;
  created_by: number | null;
  created_at: string;
}

const SORT_COLUMNS: Readonly<Record<string, string>> = {
  id: 'transfers.id',
  createdAt: 'transfers.created_at',
  transferNumber: 'transfers.transfer_number',
  sourceAmount: 'transfers.source_amount'
};

const NUMERIC_SORT_COLUMNS = new Set(['transfers.source_amount']);

const mapTransfer = (r: TransferRow): TransferDto => ({
  id: r.id,
  uuid: r.uuid,
  transferNumber: r.transfer_number,
  transferType: r.transfer_type,
  senderCustomerId: r.sender_customer_id,
  senderPartnerId: r.sender_partner_id,
  onBehalfOfCustomerId: r.on_behalf_of_customer_id,
  receiverCustomerId: r.receiver_customer_id,
  senderCustomerName: r.sender_customer_name ?? null,
  senderPartnerName: r.sender_partner_name ?? null,
  receiverCustomerName: r.receiver_customer_name ?? null,
  sourceCurrencyId: r.source_currency_id,
  destinationCurrencyId: r.destination_currency_id,
  sourceCurrencyCode: r.source_currency_code ?? null,
  destinationCurrencyCode: r.destination_currency_code ?? null,
  sourceAmount: String(r.source_amount),
  exchangeRate: String(r.exchange_rate),
  destinationAmount: String(r.destination_amount),
  feeAmount: String(r.fee_amount),
  statusId: r.status_id,
  statusCode: r.status_code,
  notes: r.notes,
  createdBy: r.created_by,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at)
});

const mapHistory = (r: StatusHistoryRow): TransferStatusHistoryDto => ({
  id: r.id,
  transferId: r.transfer_id,
  statusId: r.status_id,
  statusCode: r.status_code,
  notes: r.notes,
  createdBy: r.created_by,
  createdAt: String(r.created_at)
});

const mapDelivery = (r: DeliveryRow): TransferDeliveryDto => ({
  id: r.id,
  uuid: r.uuid,
  transferId: r.transfer_id,
  deliveryPartnerId: r.delivery_partner_id,
  receiverCustomerId: r.receiver_customer_id,
  transferAmount: String(r.transfer_amount),
  deliveryFee: String(r.delivery_fee),
  deliveryFeeCurrencyId: r.delivery_fee_currency_id,
  feePaidBy: r.fee_paid_by,
  amountDelivered: String(r.amount_delivered),
  verifiedName: r.verified_name,
  verifiedPhone: r.verified_phone,
  verifiedNationalId: r.verified_national_id,
  deliveredAt: r.delivered_at ? String(r.delivered_at) : null,
  deliveredBy: r.delivered_by,
  notes: r.notes,
  createdAt: String(r.created_at)
});

const mapCharge = (r: ChargeRow): TransferChargeDto => ({
  id: r.id,
  uuid: r.uuid,
  transferId: r.transfer_id,
  partnerId: r.partner_id,
  categoryId: r.category_id,
  chargeType: r.charge_type,
  amount: String(r.amount),
  currencyId: r.currency_id,
  description: r.description,
  cashboxId: r.cashbox_id,
  createdBy: r.created_by,
  createdAt: String(r.created_at)
});

export class TransferRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  private baseJoinedQuery(trx?: DbOrTrx) {
    return this.conn(trx)('transfers')
      .leftJoin('transfer_statuses', 'transfers.status_id', 'transfer_statuses.id')
      .leftJoin('customers as sc', 'transfers.sender_customer_id', 'sc.id')
      .leftJoin('external_partners as sp', 'transfers.sender_partner_id', 'sp.id')
      .leftJoin('customers as rc', 'transfers.receiver_customer_id', 'rc.id')
      .leftJoin('currencies as src_c', 'transfers.source_currency_id', 'src_c.id')
      .leftJoin('currencies as dst_c', 'transfers.destination_currency_id', 'dst_c.id')
      .select(
        'transfers.*',
        'transfer_statuses.code as status_code',
        'sc.full_name as sender_customer_name',
        'sp.name as sender_partner_name',
        'rc.full_name as receiver_customer_name',
        'src_c.code as source_currency_code',
        'dst_c.code as destination_currency_code'
      );
  }

  async findById(id: number, trx?: DbOrTrx): Promise<TransferDto | null> {
    const row = (await this.baseJoinedQuery(trx)
      .where('transfers.id', id)
      .first()) as TransferRow | undefined;
    return row ? mapTransfer(row) : null;
  }

  async listAllForReconciliation(trx?: DbOrTrx): Promise<TransferDto[]> {
    const rows = (await this.baseJoinedQuery(trx).orderBy('transfers.id', 'asc')) as TransferRow[];
    return rows.map(mapTransfer);
  }

  async insert(
    data: {
      uuid: string;
      deviceId: string | null;
      transferNumber: string;
      transferType: TransferType;
      senderCustomerId: number | null;
      senderPartnerId: number | null;
      onBehalfOfCustomerId: number | null;
      receiverCustomerId: number | null;
      sourceCurrencyId: number;
      destinationCurrencyId: number;
      sourceAmount: string;
      exchangeRate: string;
      destinationAmount: string;
      feeAmount: string;
      statusId: number;
      notes: string | null;
      createdBy: number;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    const res = await this.conn(trx)('transfers')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        transfer_number: data.transferNumber,
        transfer_type: data.transferType,
        sender_customer_id: data.senderCustomerId,
        sender_partner_id: data.senderPartnerId,
        on_behalf_of_customer_id: data.onBehalfOfCustomerId,
        receiver_customer_id: data.receiverCustomerId,
        source_currency_id: data.sourceCurrencyId,
        destination_currency_id: data.destinationCurrencyId,
        source_amount: data.sourceAmount,
        exchange_rate: data.exchangeRate,
        destination_amount: data.destinationAmount,
        fee_amount: data.feeAmount,
        status_id: data.statusId,
        notes: data.notes,
        created_by: data.createdBy,
        sync_version: 1,
        created_at: nowIso,
        updated_at: nowIso
      })
      .returning('id');
    return extractInsertId(res);
  }

  async updateStatus(transferId: number, statusId: number, trx?: DbOrTrx): Promise<void> {
    await this.conn(trx)('transfers')
      .where({ id: transferId })
      .update({
        status_id: statusId,
        updated_at: new Date().toISOString()
      });
  }

  async insertStatusHistory(
    data: { transferId: number; statusId: number; notes: string | null; createdBy: number },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('transfer_status_history')
      .insert({
        transfer_id: data.transferId,
        status_id: data.statusId,
        notes: data.notes,
        created_by: data.createdBy,
        created_at: new Date().toISOString()
      })
      .returning('id');
    return extractInsertId(res);
  }

  async getStatusHistory(transferId: number, trx?: DbOrTrx): Promise<TransferStatusHistoryDto[]> {
    const rows = await this.conn(trx)<StatusHistoryRow>('transfer_status_history')
      .leftJoin('transfer_statuses', 'transfer_status_history.status_id', 'transfer_statuses.id')
      .where('transfer_status_history.transfer_id', transferId)
      .select('transfer_status_history.*', 'transfer_statuses.code as status_code')
      .orderBy('transfer_status_history.created_at', 'asc')
      .orderBy('transfer_status_history.id', 'asc');
    return rows.map(mapHistory);
  }

  async findDeliveryByTransferId(transferId: number, trx?: DbOrTrx): Promise<TransferDeliveryDto | null> {
    const row = await this.conn(trx)<DeliveryRow>('transfer_deliveries').where({ transfer_id: transferId }).first();
    return row ? mapDelivery(row) : null;
  }

  async insertDelivery(
    data: {
      uuid: string;
      deviceId: string | null;
      transferId: number;
      deliveryPartnerId: number | null;
      receiverCustomerId: number;
      transferAmount: string;
      deliveryFee: string;
      deliveryFeeCurrencyId: number | null;
      feePaidBy: FeePaidBy;
      amountDelivered: string;
      verifiedName: string | null;
      verifiedPhone: string | null;
      verifiedNationalId: string | null;
      deliveredAt: string;
      deliveredBy: number;
      notes: string | null;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('transfer_deliveries')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        transfer_id: data.transferId,
        delivery_partner_id: data.deliveryPartnerId,
        receiver_customer_id: data.receiverCustomerId,
        transfer_amount: data.transferAmount,
        delivery_fee: data.deliveryFee,
        delivery_fee_currency_id: data.deliveryFeeCurrencyId,
        fee_paid_by: data.feePaidBy,
        amount_delivered: data.amountDelivered,
        verified_name: data.verifiedName,
        verified_phone: data.verifiedPhone,
        verified_national_id: data.verifiedNationalId,
        delivered_at: data.deliveredAt,
        delivered_by: data.deliveredBy,
        notes: data.notes,
        sync_version: 1,
        created_at: data.deliveredAt
      })
      .returning('id');
    return extractInsertId(res);
  }

  async insertCharge(
    data: {
      uuid: string;
      deviceId: string | null;
      transferId: number;
      partnerId: number | null;
      categoryId: number;
      chargeType: CategoryType;
      amount: string;
      currencyId: number;
      description: string | null;
      cashboxId: number | null;
      createdBy: number;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('transfer_charges')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        transfer_id: data.transferId,
        partner_id: data.partnerId,
        category_id: data.categoryId,
        charge_type: data.chargeType,
        amount: data.amount,
        currency_id: data.currencyId,
        description: data.description,
        cashbox_id: data.cashboxId,
        created_by: data.createdBy,
        sync_version: 1,
        created_at: new Date().toISOString()
      })
      .returning('id');
    return extractInsertId(res);
  }

  async findChargeById(id: number, trx?: DbOrTrx): Promise<TransferChargeDto | null> {
    const row = await this.conn(trx)<ChargeRow>('transfer_charges').where({ id }).first();
    return row ? mapCharge(row) : null;
  }

  async listChargesByTransferId(transferId: number, trx?: DbOrTrx): Promise<TransferChargeDto[]> {
    const rows = await this.conn(trx)<ChargeRow>('transfer_charges')
      .where({ transfer_id: transferId })
      .orderBy('id', 'asc');
    return rows.map(mapCharge);
  }

  async search(
    filters: {
      query?: string;
      transferNumber?: string;
      statusCode?: string;
      transferType?: TransferType;
      senderCustomerId?: number | null;
      senderPartnerId?: number | null;
      receiverCustomerId?: number | null;
      fromDate?: string;
      toDate?: string;
      page: number;
      pageSize: number;
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
    },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<TransferDto>> {
    const q = this.baseJoinedQuery(trx);

    if (filters.query) {
      const pattern = `%${escapeLikePattern(filters.query)}%`;
      q.andWhere((sub) => {
        sub
          .whereRaw("transfers.transfer_number LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("sc.full_name LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("sp.name LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("rc.full_name LIKE ? ESCAPE '\\'", [pattern]);
      });
    }
    if (filters.transferNumber) {
      const pattern = `%${escapeLikePattern(filters.transferNumber)}%`;
      q.whereRaw("transfers.transfer_number LIKE ? ESCAPE '\\'", [pattern]);
    }
    if (filters.statusCode) q.where('transfer_statuses.code', filters.statusCode);
    if (filters.transferType) q.where('transfers.transfer_type', filters.transferType);
    if (filters.senderCustomerId) q.where('transfers.sender_customer_id', filters.senderCustomerId);
    if (filters.senderPartnerId) q.where('transfers.sender_partner_id', filters.senderPartnerId);
    if (filters.receiverCustomerId) q.where('transfers.receiver_customer_id', filters.receiverCustomerId);
    if (filters.fromDate) q.where('transfers.created_at', '>=', filters.fromDate);
    if (filters.toDate) q.where('transfers.created_at', '<=', filters.toDate);

    applyAllowlistedSort(
      q,
      filters.sortBy,
      filters.sortDir,
      SORT_COLUMNS,
      'transfers.created_at',
      'desc',
      NUMERIC_SORT_COLUMNS
    );
    return paginateQuery<TransferRow, TransferDto>(q, filters.page, filters.pageSize, mapTransfer);
  }
}
