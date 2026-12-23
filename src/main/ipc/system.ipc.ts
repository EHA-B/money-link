import { z } from 'zod';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import { positiveIntSchema } from '../validators/common.validator';
import type { IpcRegisterFn } from './ipcHelper';

const syncPushPayloadSchema = z.object({
  batchSize: z.number().int().min(1).max(200).default(50),
  bearerToken: z.string().trim().min(1).optional()
}).optional();

const syncPullPayloadSchema = z.object({
  bearerToken: z.string().trim().min(1).optional()
}).optional();

export function registerSystemIpc(handle: IpcRegisterFn, container: BackendContainer): void {
  const { reconciliation, backup, systemQuery, syncEngine } = container.services;

  handle(IPC_CHANNELS.SYSTEM_RECONCILE, () => reconciliation.runIntegrityCheck());
  handle(IPC_CHANNELS.SYSTEM_BACKUP_CREATE, (payload) => backup.createBackup(payload));
  handle(IPC_CHANNELS.SYSTEM_BACKUP_VERIFY, (payload) => backup.verifyBackup(payload));
  handle(IPC_CHANNELS.AUDIT_LIST, (payload) => systemQuery.listAuditLogs(payload));
  handle(IPC_CHANNELS.NOTIFICATION_LIST, (payload) => systemQuery.listMyNotifications(Boolean(payload)));
  handle(IPC_CHANNELS.NOTIFICATION_MARK_READ, (payload) => systemQuery.markNotificationRead(positiveIntSchema.parse(payload)));

  handle(IPC_CHANNELS.SYNC_GET_STATUS, () => syncEngine.getStatus());
  handle(IPC_CHANNELS.SYNC_SET_EDITION, (payload) => syncEngine.setEdition(payload));
  handle(IPC_CHANNELS.SYNC_PUSH, (payload) => {
    const parsed = syncPushPayloadSchema.parse(payload);
    return syncEngine.pushPending(parsed?.batchSize ?? 50, parsed?.bearerToken);
  });
  handle(IPC_CHANNELS.SYNC_PULL, (payload) => {
    const parsed = syncPullPayloadSchema.parse(payload);
    return syncEngine.pullUpdates(parsed?.bearerToken);
  });
  handle(IPC_CHANNELS.SYNC_LIST_CONFLICTS, (payload) => syncEngine.listConflicts(payload === undefined ? true : Boolean(payload)));
  handle(IPC_CHANNELS.SYNC_RESOLVE_CONFLICT, (payload) => syncEngine.resolveConflict(payload));
}
