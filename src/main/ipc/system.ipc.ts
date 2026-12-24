import { z } from 'zod';
import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import { booleanFlagSchema, positiveIntSchema } from '../validators/common.validator';
import type { IpcRegisterFn } from './ipcHelper';

const syncPushPayloadSchema = z.object({
  batchSize: z.number().int().min(1).max(200).default(50),
  bearerToken: z.string().trim().min(1).optional()
}).optional();

const syncPullPayloadSchema = z.object({
  bearerToken: z.string().trim().min(1).optional()
}).optional();

const optionalBoolDefaultTrueSchema = z.boolean().optional().default(true);

export interface BackupDialogProvider {
  pickSavePath: () => Promise<string | null>;
  pickOpenPath: (title: string) => Promise<string | null>;
}

export function registerSystemIpc(
  handle: IpcRegisterFn,
  container: BackendContainer,
  backupDialogs?: BackupDialogProvider
): void {
  const { reconciliation, backup, systemQuery, syncEngine } = container.services;

  handle(IPC_CHANNELS.SYSTEM_RECONCILE, () => reconciliation.runIntegrityCheck());
  handle(IPC_CHANNELS.REPORT_DASHBOARD_SUMMARY, () => systemQuery.getDashboardSummary());

  // Always prefer main-process native save/open dialogs instead of raw renderer paths
  handle(IPC_CHANNELS.SYSTEM_BACKUP_CREATE, async (payload) => {
    const user = container.session.requireCurrentUser();
    container.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);

    if (backupDialogs) {
      const targetPath = await backupDialogs.pickSavePath();
      if (!targetPath) {
        throw new AppError('VALIDATION_ERROR', 'Backup cancelled by user');
      }
      return backup.createBackup({ targetPath });
    }
    return backup.createBackup(payload);
  });

  handle(IPC_CHANNELS.SYSTEM_BACKUP_VERIFY, async (payload) => {
    const user = container.session.requireCurrentUser();
    container.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);

    if (backupDialogs) {
      const backupPath = await backupDialogs.pickOpenPath('Select backup file to verify');
      if (!backupPath) {
        throw new AppError('VALIDATION_ERROR', 'Backup verification cancelled by user');
      }
      return backup.verifyBackup({ backupPath });
    }
    return backup.verifyBackup(payload);
  });

  handle(IPC_CHANNELS.SYSTEM_BACKUP_RESTORE, async (payload) => {
    const user = container.session.requireCurrentUser();
    container.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);

    if (backupDialogs) {
      const backupPath = await backupDialogs.pickOpenPath('Select backup file to restore');
      if (!backupPath) {
        throw new AppError('VALIDATION_ERROR', 'Backup restore cancelled by user');
      }
      return backup.restoreBackup({ backupPath });
    }
    return backup.restoreBackup(payload);
  });

  handle(IPC_CHANNELS.AUDIT_LIST, (payload) => systemQuery.listAuditLogs(payload));
  handle(IPC_CHANNELS.NOTIFICATION_LIST, (payload) =>
    systemQuery.listMyNotifications(booleanFlagSchema.parse(payload))
  );
  handle(IPC_CHANNELS.NOTIFICATION_MARK_READ, (payload) =>
    systemQuery.markNotificationRead(positiveIntSchema.parse(payload))
  );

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
  handle(IPC_CHANNELS.SYNC_LIST_CONFLICTS, (payload) =>
    syncEngine.listConflicts(optionalBoolDefaultTrueSchema.parse(payload))
  );
  handle(IPC_CHANNELS.SYNC_RESOLVE_CONFLICT, (payload) => syncEngine.resolveConflict(payload));
}
