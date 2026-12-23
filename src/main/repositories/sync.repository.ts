import type { Knex } from 'knex';
import type {
  SyncConflictDto,
  SyncConflictResolution,
  SyncOutboxItemDto,
  SyncOutboxStatus
} from '../../shared/types/sync.types';
import { extractInsertId, type DbOrTrx } from './base.repository';

interface OutboxRow {
  id: number;
  uuid: string;
  entity_table: string;
  entity_uuid: string;
  operation: string;
  payload_json: string;
  idempotency_key: string;
  status: SyncOutboxStatus;
  retry_count: number;
  last_error: string | null;
  created_at: string;
  synced_at: string | null;
}

interface SyncStateRow {
  stream_name: string;
  last_pulled_cursor: string | null;
  last_pushed_at: string | null;
  last_pulled_at: string | null;
  last_status: string | null;
  last_error: string | null;
  updated_at: string;
}

interface ConflictRow {
  id: number;
  outbox_id: number | null;
  entity_table: string;
  entity_uuid: string;
  local_payload: string;
  server_payload: string;
  resolution_status: SyncConflictResolution;
  resolved_by: number | null;
  resolved_at: string | null;
  created_at: string;
}

const mapOutbox = (r: OutboxRow): SyncOutboxItemDto => ({
  id: r.id,
  uuid: r.uuid,
  entityTable: r.entity_table,
  entityUuid: r.entity_uuid,
  operation: r.operation,
  payload: JSON.parse(r.payload_json) as Record<string, unknown>,
  idempotencyKey: r.idempotency_key,
  status: r.status,
  retryCount: Number(r.retry_count),
  lastError: r.last_error,
  createdAt: String(r.created_at),
  syncedAt: r.synced_at ? String(r.synced_at) : null
});

const mapConflict = (r: ConflictRow): SyncConflictDto => ({
  id: r.id,
  outboxId: r.outbox_id,
  entityTable: r.entity_table,
  entityUuid: r.entity_uuid,
  localPayload: JSON.parse(r.local_payload) as Record<string, unknown>,
  serverPayload: JSON.parse(r.server_payload) as Record<string, unknown>,
  resolutionStatus: r.resolution_status,
  resolvedBy: r.resolved_by,
  resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
  createdAt: String(r.created_at)
});

export class SyncRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async insertOutbox(
    data: {
      uuid: string;
      entityTable: string;
      entityUuid: string;
      operation: string;
      payload: Record<string, unknown>;
      idempotencyKey: string;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('sync_outbox')
      .insert({
        uuid: data.uuid,
        entity_table: data.entityTable,
        entity_uuid: data.entityUuid,
        operation: data.operation,
        payload_json: JSON.stringify(data.payload),
        idempotency_key: data.idempotencyKey,
        status: 'PENDING',
        retry_count: 0,
        created_at: new Date().toISOString()
      })
      .returning('id');
    return extractInsertId(res);
  }

  async listPendingOutbox(limit = 50, trx?: DbOrTrx): Promise<SyncOutboxItemDto[]> {
    const rows = await this.conn(trx)<OutboxRow>('sync_outbox')
      .whereIn('status', ['PENDING', 'FAILED'])
      .orderBy('id', 'asc')
      .limit(limit);
    return rows.map(mapOutbox);
  }

  async markOutboxStatus(
    id: number,
    status: SyncOutboxStatus,
    extra?: { error?: string | null; incrementRetry?: boolean; syncedAt?: string | null },
    trx?: DbOrTrx
  ): Promise<void> {
    const conn = this.conn(trx);
    const update: Record<string, unknown> = { status };
    if (extra?.error !== undefined) update.last_error = extra.error;
    if (extra?.syncedAt !== undefined) update.synced_at = extra.syncedAt;
    if (extra?.incrementRetry) {
      await conn('sync_outbox')
        .where({ id })
        .update(update)
        .increment('retry_count', 1);
      return;
    }
    await conn('sync_outbox').where({ id }).update(update);
  }

  async countOutboxByStatus(status: SyncOutboxStatus, trx?: DbOrTrx): Promise<number> {
    const row = await this.conn(trx)('sync_outbox')
      .where({ status })
      .count<{ cnt: string | number }>('* as cnt')
      .first();
    return Number(row?.cnt ?? 0);
  }

  async getSyncState(streamName = 'default', trx?: DbOrTrx): Promise<SyncStateRow | undefined> {
    return this.conn(trx)<SyncStateRow>('sync_state').where({ stream_name: streamName }).first();
  }

  async updateSyncState(
    streamName: string,
    patch: {
      last_pulled_cursor?: string | null;
      last_pushed_at?: string | null;
      last_pulled_at?: string | null;
      last_status?: string | null;
      last_error?: string | null;
    },
    trx?: DbOrTrx
  ): Promise<void> {
    const conn = this.conn(trx);
    const existing = await conn('sync_state').where({ stream_name: streamName }).first();
    if (existing) {
      await conn('sync_state').where({ stream_name: streamName }).update({
        ...patch,
        updated_at: new Date().toISOString()
      });
    } else {
      await conn('sync_state').insert({
        stream_name: streamName,
        ...patch,
        updated_at: new Date().toISOString()
      });
    }
  }

  async insertConflict(
    data: {
      outboxId: number | null;
      entityTable: string;
      entityUuid: string;
      localPayload: Record<string, unknown>;
      serverPayload: Record<string, unknown>;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('sync_conflicts')
      .insert({
        outbox_id: data.outboxId,
        entity_table: data.entityTable,
        entity_uuid: data.entityUuid,
        local_payload: JSON.stringify(data.localPayload),
        server_payload: JSON.stringify(data.serverPayload),
        resolution_status: 'OPEN',
        created_at: new Date().toISOString()
      })
      .returning('id');
    return extractInsertId(res);
  }

  async listConflicts(onlyOpen = true, trx?: DbOrTrx): Promise<SyncConflictDto[]> {
    const q = this.conn(trx)<ConflictRow>('sync_conflicts').orderBy('id', 'desc');
    if (onlyOpen) q.where({ resolution_status: 'OPEN' });
    return (await q).map(mapConflict);
  }

  async countOpenConflicts(trx?: DbOrTrx): Promise<number> {
    const row = await this.conn(trx)('sync_conflicts')
      .where({ resolution_status: 'OPEN' })
      .count<{ cnt: string | number }>('* as cnt')
      .first();
    return Number(row?.cnt ?? 0);
  }

  async findConflictById(id: number, trx?: DbOrTrx): Promise<SyncConflictDto | null> {
    const row = await this.conn(trx)<ConflictRow>('sync_conflicts').where({ id }).first();
    return row ? mapConflict(row) : null;
  }

  async resolveConflict(
    id: number,
    resolution: SyncConflictResolution,
    resolvedBy: number,
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('sync_conflicts')
      .where({ id })
      .update({
        resolution_status: resolution,
        resolved_by: resolvedBy,
        resolved_at: new Date().toISOString()
      });
  }
}
