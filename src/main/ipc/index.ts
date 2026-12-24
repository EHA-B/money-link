import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import type { BackendContainer } from '../container';
import { registerAuthIpc } from './auth.ipc';
import { registerFinanceIpc } from './finance.ipc';
import { createIpcRegistrar } from './ipcHelper';
import { registerOperationsIpc } from './operations.ipc';
import { registerReferenceAndCustomerIpc } from './reference.ipc';
import { registerSystemIpc, type BackupDialogProvider } from './system.ipc';

export interface RegisterAllIpcOptions {
  backupDialogs?: BackupDialogProvider;
}

export function registerAllIpcHandlers(
  ipcMain: IpcMain,
  container: BackendContainer,
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean,
  options: RegisterAllIpcOptions = {}
): void {
  const handle = createIpcRegistrar(ipcMain, { isTrustedSender, container });

  registerAuthIpc(handle, container);
  registerReferenceAndCustomerIpc(handle, container);
  registerFinanceIpc(handle, container);
  registerOperationsIpc(handle, container);
  registerSystemIpc(handle, container, options.backupDialogs);
}
