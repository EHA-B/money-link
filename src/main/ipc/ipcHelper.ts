import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { AppError, normalizeError } from '../../shared/errors';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import { fail, ok, type IpcResponse } from '../../shared/types/envelope';
import type { BackendContainer } from '../container';
import { logger } from '../utils/logger';

const PUBLIC_IPC_CHANNELS: ReadonlySet<string> = new Set([
  IPC_CHANNELS.AUTH_LOGIN,
  IPC_CHANNELS.AUTH_LOGOUT,
  IPC_CHANNELS.AUTH_GET_SESSION
]);

export interface IpcRegistrarOptions {
  /**
   * Validates that the IPC message originates from the trusted app window/frame.
   */
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean;
  /**
   * Container (or getter for dynamic reload after DB restore) used by the Global IPC Auth Gate
   * to enforce authentication, active-user status, and mandatory password change BEFORE validation runs.
   */
  container: BackendContainer | (() => BackendContainer);
}

export function createIpcRegistrar(ipcMain: IpcMain, options: IpcRegistrarOptions) {
  const getContainer =
    typeof options.container === 'function' ? options.container : () => options.container as BackendContainer;

  return function handle<TResult>(
    channel: string,
    handler: (payload: unknown, event: IpcMainInvokeEvent) => Promise<TResult> | TResult
  ): void {
    ipcMain.handle(channel, async (event, payload: unknown): Promise<IpcResponse<TResult>> => {
      try {
        if (!options.isTrustedSender(event)) {
          throw new AppError('INVALID_IPC_SENDER', 'Untrusted IPC sender');
        }

        // Global IPC Auth Gate runs BEFORE any Zod validation or handler logic
        if (!PUBLIC_IPC_CHANNELS.has(channel)) {
          const container = getContainer();
          const user = container.session.requireCurrentUser();
          const fresh = await container.repositories.user.findRawById(user.id);
          if (!fresh || Number(fresh.is_active) !== 1) {
            container.session.invalidateUser(user.id);
            throw new AppError('ACCOUNT_INACTIVE', 'User account is deactivated');
          }
          if (
            Number(fresh.must_change_password ?? 0) === 1 &&
            channel !== IPC_CHANNELS.AUTH_CHANGE_PASSWORD
          ) {
            throw new AppError(
              'UNAUTHORIZED',
              'Password change is required before accessing system features'
            );
          }
        }

        const data = await handler(payload, event);
        return ok(data);
      } catch (err) {
        const normalized = normalizeError(err);
        if (normalized.code === 'INTERNAL_ERROR') {
          logger.error('ipc.internal_error', {
            channel,
            errorName: err instanceof Error ? err.name : typeof err
          });
        }
        return fail(normalized.code, normalized.message, normalized.details);
      }
    });
  };
}

export type IpcRegisterFn = ReturnType<typeof createIpcRegistrar>;
