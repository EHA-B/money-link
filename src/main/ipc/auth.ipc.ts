import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import type { IpcRegisterFn } from './ipcHelper';
import { positiveIntSchema } from '../validators/common.validator';

export function registerAuthIpc(
  handle: IpcRegisterFn,
  containerOrGetter: BackendContainer | (() => BackendContainer)
): void {
  const getContainer =
    typeof containerOrGetter === 'function' ? containerOrGetter : () => containerOrGetter;

  handle(IPC_CHANNELS.AUTH_LOGIN, (payload) => getContainer().services.auth.login(payload));
  handle(IPC_CHANNELS.AUTH_LOGOUT, () => getContainer().services.auth.logout());
  handle(IPC_CHANNELS.AUTH_GET_SESSION, () => getContainer().services.auth.getCurrentSession());
  handle(IPC_CHANNELS.AUTH_CHANGE_PASSWORD, (payload) => getContainer().services.auth.changePassword(payload));
  handle(IPC_CHANNELS.USER_CREATE, (payload) => getContainer().services.auth.createUser(payload));
  handle(IPC_CHANNELS.USER_UPDATE, (payload) => getContainer().services.auth.updateUser(payload));
  handle(IPC_CHANNELS.USER_DEACTIVATE, (payload) =>
    getContainer().services.auth.deactivateUser(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.USER_ASSIGN_ROLES, (payload) => getContainer().services.auth.assignRoles(payload));
  handle(IPC_CHANNELS.USER_LIST, () => getContainer().services.auth.listUsers());
  handle(IPC_CHANNELS.ROLE_LIST, () => getContainer().services.auth.listRoles());
}
