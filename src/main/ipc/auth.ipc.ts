import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import type { IpcRegisterFn } from './ipcHelper';
import { positiveIntSchema } from '../validators/common.validator';

export function registerAuthIpc(handle: IpcRegisterFn, container: BackendContainer): void {
  const { auth } = container.services;
  handle(IPC_CHANNELS.AUTH_LOGIN, (payload) => auth.login(payload));
  handle(IPC_CHANNELS.AUTH_LOGOUT, () => auth.logout());
  handle(IPC_CHANNELS.AUTH_GET_SESSION, () => auth.getCurrentSession());
  handle(IPC_CHANNELS.AUTH_CHANGE_PASSWORD, (payload) => auth.changePassword(payload));
  handle(IPC_CHANNELS.USER_CREATE, (payload) => auth.createUser(payload));
  handle(IPC_CHANNELS.USER_UPDATE, (payload) => auth.updateUser(payload));
  handle(IPC_CHANNELS.USER_DEACTIVATE, (payload) => auth.deactivateUser(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.USER_ASSIGN_ROLES, (payload) => auth.assignRoles(payload));
  handle(IPC_CHANNELS.USER_LIST, () => auth.listUsers());
  handle(IPC_CHANNELS.ROLE_LIST, () => auth.listRoles());
}
