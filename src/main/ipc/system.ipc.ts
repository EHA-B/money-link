import { z } from 'zod';
import { AppError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import type { RestoreBackupHooks } from '../services/backup.service';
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
  containerOrGetter: BackendContainer | (() => BackendContainer),
  backupDialogs?: BackupDialogProvider,
  restoreHooks?: RestoreBackupHooks
): void {
  const getContainer =
    typeof containerOrGetter === 'function' ? containerOrGetter : () => containerOrGetter;

  handle(IPC_CHANNELS.SYSTEM_RECONCILE, () => getContainer().services.reconciliation.runIntegrityCheck());
  handle(IPC_CHANNELS.REPORT_DASHBOARD_SUMMARY, () => getContainer().services.systemQuery.getDashboardSummary());

  // Always prefer main-process native save/open dialogs instead of raw renderer paths
  handle(IPC_CHANNELS.SYSTEM_BACKUP_CREATE, async (payload) => {
    const container = getContainer();
    const user = container.session.requireCurrentUser();
    container.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);

    if (backupDialogs) {
      const targetPath = await backupDialogs.pickSavePath();
      if (!targetPath) {
        throw new AppError('VALIDATION_ERROR', 'Backup cancelled by user');
      }
      return container.services.backup.createBackup({ targetPath });
    }
    return container.services.backup.createBackup(payload);
  });

  handle(IPC_CHANNELS.SYSTEM_BACKUP_VERIFY, async (payload) => {
    const container = getContainer();
    const user = container.session.requireCurrentUser();
    container.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);

    if (backupDialogs) {
      const backupPath = await backupDialogs.pickOpenPath('Select backup file to verify');
      if (!backupPath) {
        throw new AppError('VALIDATION_ERROR', 'Backup verification cancelled by user');
      }
      return container.services.backup.verifyBackup({ backupPath });
    }
    return container.services.backup.verifyBackup(payload);
  });

  handle(IPC_CHANNELS.SYSTEM_BACKUP_RESTORE, async (payload) => {
    const container = getContainer();
    const user = container.session.requireCurrentUser();
    container.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);

    if (backupDialogs) {
      const backupPath = await backupDialogs.pickOpenPath('Select backup file to restore');
      if (!backupPath) {
        throw new AppError('VALIDATION_ERROR', 'Backup restore cancelled by user');
      }
      return container.services.backup.restoreBackup({ backupPath }, restoreHooks);
    }
    return container.services.backup.restoreBackup(payload, restoreHooks);
  });

  handle(IPC_CHANNELS.AUDIT_LIST, (payload) => getContainer().services.systemQuery.listAuditLogs(payload));
  handle(IPC_CHANNELS.NOTIFICATION_LIST, (payload) =>
    getContainer().services.systemQuery.listMyNotifications(booleanFlagSchema.parse(payload))
  );
  handle(IPC_CHANNELS.NOTIFICATION_MARK_READ, (payload) =>
    getContainer().services.systemQuery.markNotificationRead(positiveIntSchema.parse(payload))
  );

  handle(IPC_CHANNELS.SYNC_GET_STATUS, () => getContainer().services.syncEngine.getStatus());
  handle(IPC_CHANNELS.SYNC_SET_EDITION, (payload) => getContainer().services.syncEngine.setEdition(payload));
  handle(IPC_CHANNELS.SYNC_PUSH, (payload) => {
    const parsed = syncPushPayloadSchema.parse(payload);
    return getContainer().services.syncEngine.pushPending(parsed?.batchSize ?? 50, parsed?.bearerToken);
  });
  handle(IPC_CHANNELS.SYNC_PULL, (payload) => {
    const parsed = syncPullPayloadSchema.parse(payload);
    return getContainer().services.syncEngine.pullUpdates(parsed?.bearerToken);
  });
  handle(IPC_CHANNELS.SYNC_LIST_CONFLICTS, (payload) =>
    getContainer().services.syncEngine.listConflicts(optionalBoolDefaultTrueSchema.parse(payload))
  );
  handle(IPC_CHANNELS.SYNC_RESOLVE_CONFLICT, (payload) => getContainer().services.syncEngine.resolveConflict(payload));
}
