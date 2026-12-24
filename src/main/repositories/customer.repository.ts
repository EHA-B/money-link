import type { Knex } from 'knex';
import type { CustomerDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import {
  applyAllowlistedSort,
  escapeLikePattern,
  extractInsertId,
  paginateQuery,
  type DbOrTrx
} from './base.repository';

interface CustomerRow {
  id: number;
  uuid: string | null;
  full_name: string;
  phone: string | null;
  national_id: string | null;
  address: string | null;
  notes: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

const SORT_COLUMNS: Readonly<Record<string, string>> = {
  id: 'id',
  fullName: 'full_name',
  createdAt: 'created_at'
};

const mapCustomer = (r: CustomerRow): CustomerDto => ({
  id: r.id,
  uuid: r.uuid,
  fullName: r.full_name,
  phone: r.phone,
  nationalId: r.national_id,
  address: r.address,
  notes: r.notes,
  isActive: Number(r.is_active) === 1,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at)
});

export class CustomerRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async findById(id: number, trx?: DbOrTrx): Promise<CustomerDto | null> {
    const row = await this.conn(trx)<CustomerRow>('customers').where({ id }).first();
    return row ? mapCustomer(row) : null;
  }

  async insert(
    data: {
      uuid: string;
      deviceId: string | null;
      fullName: string;
      phone: string | null;
      nationalId: string | null;
      address: string | null;
      notes: string | null;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    const res = await this.conn(trx)('customers')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        full_name: data.fullName,
        phone: data.phone,
        national_id: data.nationalId,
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
      full_name?: string;
      phone?: string | null;
      national_id?: string | null;
      address?: string | null;
      notes?: string | null;
      is_active?: number;
      deleted_at?: string | null;
    },
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('customers')
      .where({ id })
      .update({
        ...patch,
        updated_at: new Date().toISOString()
      });
  }

  async search(
    filters: {
      query?: string;
      phone?: string;
      nationalId?: string;
      includeInactive: boolean;
      page: number;
      pageSize: number;
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
    },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<CustomerDto>> {
    const q = this.conn(trx)('customers');
    if (!filters.includeInactive) {
      q.where('is_active', 1);
    }
    if (filters.phone) {
      q.where('phone', filters.phone);
    }
    if (filters.nationalId) {
      q.where('national_id', filters.nationalId);
    }
    if (filters.query) {
      const pattern = `%${escapeLikePattern(filters.query)}%`;
      q.andWhere((sub) => {
        sub
          .whereRaw("full_name LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("phone LIKE ? ESCAPE '\\'", [pattern])
          .orWhereRaw("national_id LIKE ? ESCAPE '\\'", [pattern]);
      });
    }
    applyAllowlistedSort(q, filters.sortBy, filters.sortDir, SORT_COLUMNS, 'created_at', 'desc');
    return paginateQuery<CustomerRow, CustomerDto>(q, filters.page, filters.pageSize, mapCustomer);
  }
}
