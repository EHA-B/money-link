import { AppError } from '../../../shared/errors';
import type {
  SyncOutboxItemDto,
  SyncPullResult,
  SyncPushItemResult
} from '../../../shared/types/sync.types';

export interface SyncAuthContext {
  deviceId: string;
  tenantId: string;
  bearerToken?: string;
}

export interface ISyncTransport {
  pushBatch(items: SyncOutboxItemDto[], auth: SyncAuthContext): Promise<SyncPushItemResult[]>;
  pullDelta(cursor: string | null, auth: SyncAuthContext): Promise<SyncPullResult>;
}

/**
 * Used in OFFLINE edition (zero network calls, zero server dependency).
 */
export class NoOpSyncTransport implements ISyncTransport {
  async pushBatch(): Promise<SyncPushItemResult[]> {
    throw new AppError('SYNC_DISABLED', 'Online PostgreSQL sync is disabled in OFFLINE edition');
  }

  async pullDelta(): Promise<SyncPullResult> {
    throw new AppError('SYNC_DISABLED', 'Online PostgreSQL sync is disabled in OFFLINE edition');
  }
}

/**
 * HTTPS client targeting the future PostgreSQL Sync API.
 * Strictly invoked OUTSIDE any SQLite write transaction (Rule 30).
 */
export class HttpSyncTransport implements ISyncTransport {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 15_000
  ) {}

  private buildHeaders(auth: SyncAuthContext): Record<string, string> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-device-id': auth.deviceId,
      'x-tenant-id': auth.tenantId
    };
    if (auth.bearerToken) {
      headers.authorization = `Bearer ${auth.bearerToken}`;
    }
    return headers;
  }

  async pushBatch(items: SyncOutboxItemDto[], auth: SyncAuthContext): Promise<SyncPushItemResult[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const url = `${this.baseUrl.replace(/\/+$/, '')}/api/v1/sync/push`;
      const response = await fetch(url, {
        method: 'POST',
        headers: this.buildHeaders(auth),
        body: JSON.stringify({ items }),
        signal: controller.signal
      });
      if (!response.ok) {
        throw new AppError('SYNC_FAILED', `Sync push failed with HTTP ${response.status}`);
      }
      const json = (await response.json()) as { results?: SyncPushItemResult[] };
      return Array.isArray(json.results) ? json.results : [];
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('SYNC_FAILED', 'Unable to reach remote sync server');
    } finally {
      clearTimeout(timer);
    }
  }

  async pullDelta(cursor: string | null, auth: SyncAuthContext): Promise<SyncPullResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const params = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
      const url = `${this.baseUrl.replace(/\/+$/, '')}/api/v1/sync/pull${params}`;
      const response = await fetch(url, {
        method: 'GET',
        headers: this.buildHeaders(auth),
        signal: controller.signal
      });
      if (!response.ok) {
        throw new AppError('SYNC_FAILED', `Sync pull failed with HTTP ${response.status}`);
      }
      return (await response.json()) as SyncPullResult;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('SYNC_FAILED', 'Unable to reach remote sync server');
    } finally {
      clearTimeout(timer);
    }
  }
}
