export type AppEdition = 'OFFLINE' | 'ONLINE_SYNC';

export type SyncOutboxStatus = 'PENDING' | 'IN_FLIGHT' | 'SYNCED' | 'CONFLICT' | 'FAILED';

export type SyncConflictResolution = 'OPEN' | 'RESOLVED_LOCAL' | 'RESOLVED_SERVER' | 'DISMISSED';

export interface SyncStatusDto {
  edition: AppEdition;
  deviceId: string;
  tenantId: string | null;
  syncApiUrl: string | null;
  outboxEnabled: boolean;
  pendingCount: number;
  failedCount: number;
  openConflictCount: number;
  lastPushedAt: string | null;
  lastPulledAt: string | null;
  lastPulledCursor: string | null;
  lastStatus: string | null;
  lastError: string | null;
}

export interface SyncOutboxItemDto {
  id: number;
  uuid: string;
  entityTable: string;
  entityUuid: string;
  operation: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  status: SyncOutboxStatus;
  retryCount: number;
  lastError: string | null;
  createdAt: string;
  syncedAt: string | null;
}

export interface SyncConflictDto {
  id: number;
  outboxId: number | null;
  entityTable: string;
  entityUuid: string;
  localPayload: Record<string, unknown>;
  serverPayload: Record<string, unknown>;
  resolutionStatus: SyncConflictResolution;
  resolvedBy: number | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface SyncPushItemResult {
  outboxUuid: string;
  status: 'SYNCED' | 'CONFLICT' | 'FAILED';
  serverPayload?: Record<string, unknown>;
  error?: string;
}

export interface SyncPushResult {
  attempted: number;
  synced: number;
  conflicts: number;
  failed: number;
}

export interface SyncPullRecord {
  entityTable: string;
  entityUuid: string;
  operation: 'UPSERT' | 'DELETE';
  payload: Record<string, unknown>;
  syncVersion: number;
  updatedAt: string;
}

export interface SyncPullResult {
  records: SyncPullRecord[];
  nextCursor: string;
  hasMore: boolean;
}
