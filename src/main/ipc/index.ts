import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import type { BackendContainer } from '../container';
import type { RestoreBackupHooks } from '../services/backup.service';
import { registerAuthIpc } from './auth.ipc';
import { registerFinanceIpc } from './finance.ipc';
import { createIpcRegistrar } from './ipcHelper';
import { registerOperationsIpc } from './operations.ipc';
import { registerReferenceAndCustomerIpc } from './reference.ipc';
import { registerSystemIpc, type BackupDialogProvider } from './system.ipc';

export interface RegisterAllIpcOptions {
  backupDialogs?: BackupDialogProvider;
  restoreHooks?: RestoreBackupHooks;
}

export function registerAllIpcHandlers(
  ipcMain: IpcMain,
  containerOrGetter: BackendContainer | (() => BackendContainer),
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean,
  options: RegisterAllIpcOptions = {}
): void {
  const handle = createIpcRegistrar(ipcMain, { isTrustedSender, container: containerOrGetter });

  registerAuthIpc(handle, containerOrGetter);
  registerReferenceAndCustomerIpc(handle, containerOrGetter);
  registerFinanceIpc(handle, containerOrGetter);
  registerOperationsIpc(handle, containerOrGetter);
  registerSystemIpc(handle, containerOrGetter, options.backupDialogs, options.restoreHooks);
}
