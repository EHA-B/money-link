import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { AppError, normalizeError } from '../../shared/errors';
import { fail, ok, type IpcResponse } from '../../shared/types/envelope';
import { logger } from '../utils/logger';

export interface IpcRegistrarOptions {
  /**
   * Validates that the IPC message originates from the trusted app window/frame (Rule 3).
   */
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean;
}

export function createIpcRegistrar(ipcMain: IpcMain, options: IpcRegistrarOptions) {
  return function handle<TResult>(
    channel: string,
    handler: (payload: unknown, event: IpcMainInvokeEvent) => Promise<TResult> | TResult
  ): void {
    ipcMain.handle(channel, async (event, payload: unknown): Promise<IpcResponse<TResult>> => {
      try {
        if (!options.isTrustedSender(event)) {
          throw new AppError('INVALID_IPC_SENDER', 'Untrusted IPC sender');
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
