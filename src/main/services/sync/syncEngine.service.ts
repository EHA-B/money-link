import type { Knex } from 'knex';
import { AppError } from '../../../shared/errors';
import type {
  AppEdition,
  SyncConflictDto,
  SyncConflictResolution,
  SyncPullResult,
  SyncPushResult,
  SyncStatusDto
} from '../../../shared/types/sync.types';
import { AuditService } from '../../audit/audit.service';
import { AuthorizationService } from '../../auth/authorization.service';
import { SessionService } from '../../auth/session.service';
import { withWriteTransaction } from '../../db/dialect';
import { ReferenceRepository } from '../../repositories/reference.repository';
import { SyncRepository } from '../../repositories/sync.repository';
import { resolveConflictSchema, setEditionSchema } from '../../validators/system.validator';
import { HttpSyncTransport, NoOpSyncTransport, type ISyncTransport } from './syncTransport';

export class SyncEngineService {
  private customTransport: ISyncTransport | null = null;

  constructor(
    private readonly db: Knex,
    private readonly syncRepo: SyncRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService
  ) {}

  setTransportForTesting(transport: ISyncTransport | null): void {
    this.customTransport = transport;
  }

  private async resolveTransport(): Promise<{
    transport: ISyncTransport;
    edition: AppEdition;
    deviceId: string;
    tenantId: string;
  }> {
    const editionRaw = await this.refRepo.getSetting('edition');
    const edition: AppEdition = editionRaw === 'ONLINE_SYNC' ? 'ONLINE_SYNC' : 'OFFLINE';
    const deviceId = (await this.refRepo.getSetting('device_id')) ?? 'unknown-device';
    const tenantId = (await this.refRepo.getSetting('tenant_id')) ?? '';
    const syncApiUrl = (await this.refRepo.getSetting('sync_api_url')) ?? '';

    if (edition !== 'ONLINE_SYNC') {
      return { transport: new NoOpSyncTransport(), edition, deviceId, tenantId };
    }

    if (this.customTransport) {
      return { transport: this.customTransport, edition, deviceId, tenantId };
    }

    if (!syncApiUrl) {
      throw new AppError('SYNC_FAILED', 'sync_api_url is not configured for ONLINE_SYNC edition');
    }

    return {
      transport: new HttpSyncTransport(syncApiUrl),
      edition,
      deviceId,
      tenantId
    };
  }

  async getStatus(): Promise<SyncStatusDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['SYNC_MANAGE', 'SETTINGS_MANAGE', 'REPORT_VIEW']);

    const [
      editionRaw,
      deviceId,
      tenantId,
      syncApiUrl,
      outboxEnabledRaw,
      pendingCount,
      failedCount,
      openConflictCount,
      state
    ] = await Promise.all([
      this.refRepo.getSetting('edition'),
      this.refRepo.getSetting('device_id'),
      this.refRepo.getSetting('tenant_id'),
      this.refRepo.getSetting('sync_api_url'),
      this.refRepo.getSetting('sync_outbox_enabled'),
      this.syncRepo.countOutboxByStatus('PENDING'),
      this.syncRepo.countOutboxByStatus('FAILED'),
      this.syncRepo.countOpenConflicts(),
      this.syncRepo.getSyncState('default')
    ]);

    return {
      edition: editionRaw === 'ONLINE_SYNC' ? 'ONLINE_SYNC' : 'OFFLINE',
      deviceId: deviceId ?? 'unknown-device',
      tenantId: tenantId || null,
      syncApiUrl: syncApiUrl || null,
      outboxEnabled: outboxEnabledRaw === 'true',
      pendingCount,
      failedCount,
      openConflictCount,
      lastPushedAt: state?.last_pushed_at ? String(state.last_pushed_at) : null,
      lastPulledAt: state?.last_pulled_at ? String(state.last_pulled_at) : null,
      lastPulledCursor: state?.last_pulled_cursor ?? null,
      lastStatus: state?.last_status ?? null,
      lastError: state?.last_error ?? null
    };
  }

  async setEdition(input: unknown): Promise<SyncStatusDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['SYNC_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = setEditionSchema.parse(input);

    await withWriteTransaction(this.db, async (trx) => {
      const oldEdition = await this.refRepo.getSetting('edition', trx);
      await this.refRepo.setSetting('edition', parsed.edition, undefined, trx);
      await this.refRepo.setSetting(
        'sync_outbox_enabled',
        parsed.edition === 'ONLINE_SYNC' ? 'true' : 'false',
        undefined,
        trx
      );
      if (parsed.syncApiUrl !== undefined) {
        await this.refRepo.setSetting('sync_api_url', parsed.syncApiUrl, undefined, trx);
      }
      if (parsed.tenantId !== undefined) {
        await this.refRepo.setSetting('tenant_id', parsed.tenantId, undefined, trx);
      }
      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'app_settings',
        recordId: null,
        action: 'SET_EDITION',
        oldValues: { edition: oldEdition },
        newValues: { edition: parsed.edition, hasSyncUrl: Boolean(parsed.syncApiUrl), tenantId: parsed.tenantId }
      });
    });

    return this.getStatus();
  }

  /**
   * Pushes pending outbox items to the remote PostgreSQL Sync API.
   * CRITICAL (Rule 30): Network I/O executes strictly OUTSIDE any DB transaction.
   */
  async pushPending(batchSize = 50, bearerToken?: string): Promise<SyncPushResult> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SYNC_MANAGE');

    const { transport, edition, deviceId, tenantId } = await this.resolveTransport();
    if (edition !== 'ONLINE_SYNC') {
      throw new AppError('SYNC_DISABLED', 'Online PostgreSQL sync is disabled in OFFLINE edition');
    }

    const items = await this.syncRepo.listPendingOutbox(Math.min(200, Math.max(1, batchSize)));
    if (items.length === 0) {
      return { attempted: 0, synced: 0, conflicts: 0, failed: 0 };
    }

    // Step 1: mark IN_FLIGHT in short transaction
    await withWriteTransaction(this.db, async (trx) => {
      for (const item of items) {
        await this.syncRepo.markOutboxStatus(item.id, 'IN_FLIGHT', undefined, trx);
      }
    });

    // Step 2: execute remote network call outside any transaction
    let results;
    try {
      results = await transport.pushBatch(items, { deviceId, tenantId, bearerToken });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync push failed';
      await withWriteTransaction(this.db, async (trx) => {
        for (const item of items) {
          await this.syncRepo.markOutboxStatus(item.id, 'FAILED', { error: msg, incrementRetry: true }, trx);
        }
        await this.syncRepo.updateSyncState('default', { last_status: 'FAILED', last_error: msg }, trx);
      });
      throw err instanceof AppError ? err : new AppError('SYNC_FAILED', msg);
    }

    // Step 3: apply server acknowledgements in short transaction
    const byUuid = new Map(items.map((i) => [i.uuid, i]));
    let synced = 0;
    let conflicts = 0;
    let failed = 0;
    const now = new Date().toISOString();

    await withWriteTransaction(this.db, async (trx) => {
      for (const r of results) {
        const item = byUuid.get(r.outboxUuid);
        if (!item) continue;
        byUuid.delete(r.outboxUuid);

        if (r.status === 'SYNCED') {
          await this.syncRepo.markOutboxStatus(item.id, 'SYNCED', { error: null, syncedAt: now }, trx);
          synced += 1;
        } else if (r.status === 'CONFLICT') {
          await this.syncRepo.markOutboxStatus(item.id, 'CONFLICT', { error: r.error ?? 'Conflict reported by server' }, trx);
          await this.syncRepo.insertConflict(
            {
              outboxId: item.id,
              entityTable: item.entityTable,
              entityUuid: item.entityUuid,
              localPayload: item.payload,
              serverPayload: r.serverPayload ?? {}
            },
            trx
          );
          conflicts += 1;
        } else {
          await this.syncRepo.markOutboxStatus(
            item.id,
            'FAILED',
            { error: r.error ?? 'Server rejected item', incrementRetry: true },
            trx
          );
          failed += 1;
        }
      }

      // Any unacknowledged items stay retryable
      for (const missing of byUuid.values()) {
        await this.syncRepo.markOutboxStatus(
          missing.id,
          'FAILED',
          { error: 'Missing acknowledgement from sync server', incrementRetry: true },
          trx
        );
        failed += 1;
      }

      await this.syncRepo.updateSyncState(
        'default',
        {
          last_pushed_at: now,
          last_status: conflicts > 0 || failed > 0 ? 'PARTIAL' : 'OK',
          last_error: null
        },
        trx
      );
    });

    return { attempted: items.length, synced, conflicts, failed };
  }

  /**
   * Pulls delta updates from the remote PostgreSQL Sync API.
   * Applying deltas to domain tables is pluggable as each remote entity schema is finalized;
   * cursor progression and state tracking are stored atomically.
   */
  async pullUpdates(bearerToken?: string): Promise<SyncPullResult> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SYNC_MANAGE');

    const { transport, edition, deviceId, tenantId } = await this.resolveTransport();
    if (edition !== 'ONLINE_SYNC') {
      throw new AppError('SYNC_DISABLED', 'Online PostgreSQL sync is disabled in OFFLINE edition');
    }

    const state = await this.syncRepo.getSyncState('default');
    const cursor = state?.last_pulled_cursor ?? null;

    // Network call strictly outside any DB transaction
    const result = await transport.pullDelta(cursor, { deviceId, tenantId, bearerToken });

    await withWriteTransaction(this.db, async (trx) => {
      await this.syncRepo.updateSyncState(
        'default',
        {
          last_pulled_cursor: result.nextCursor,
          last_pulled_at: new Date().toISOString(),
          last_status: 'OK',
          last_error: null
        },
        trx
      );
    });

    return result;
  }

  async listConflicts(onlyOpen = true): Promise<SyncConflictDto[]> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SYNC_MANAGE');
    return this.syncRepo.listConflicts(onlyOpen);
  }

  async resolveConflict(input: unknown): Promise<SyncConflictDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SYNC_MANAGE');
    const parsed = resolveConflictSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const existing = await this.syncRepo.findConflictById(parsed.conflictId, trx);
      if (!existing) {
        throw new AppError('NOT_FOUND', 'Sync conflict not found');
      }

      await this.syncRepo.resolveConflict(
        parsed.conflictId,
        parsed.resolution as SyncConflictResolution,
        user.id,
        trx
      );
      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'sync_conflicts',
        recordId: parsed.conflictId,
        action: 'RESOLVE_CONFLICT',
        oldValues: { resolutionStatus: existing.resolutionStatus },
        newValues: { resolutionStatus: parsed.resolution }
      });

      const updated = await this.syncRepo.findConflictById(parsed.conflictId, trx);
      if (!updated) throw new AppError('NOT_FOUND', 'Sync conflict not found');
      return updated;
    });
  }
}
