import type { ErrorCode } from '../errors';

export interface IpcSuccess<T> {
  success: true;
  data: T;
}

export interface IpcFailure {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type IpcResponse<T> = IpcSuccess<T> | IpcFailure;

export function ok<T>(data: T): IpcSuccess<T> {
  return { success: true, data };
}

export function fail(
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>
): IpcFailure {
  return {
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {})
    }
  };
}

export interface PaginationParams {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export interface PaginatedResult<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
