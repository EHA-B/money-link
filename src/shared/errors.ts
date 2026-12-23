import { ZodError } from 'zod';

export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_INACTIVE'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'DUPLICATE_ENTRY'
  | 'HAS_DEPENDENCIES'
  | 'DATABASE_BUSY'
  | 'DATABASE_READONLY'
  | 'INTERNAL_ERROR'
  | 'TRANSFER_NOT_FOUND'
  | 'TRANSFER_ALREADY_DELIVERED'
  | 'INVALID_TRANSFER_STATE'
  | 'DUPLICATE_IDEMPOTENCY_KEY'
  | 'INSUFFICIENT_CASHBOX_BALANCE'
  | 'CASHBOX_NOT_FOUND'
  | 'CASHBOX_INACTIVE'
  | 'CURRENCY_MISMATCH'
  | 'PARTNER_NOT_FOUND'
  | 'PARTNER_ACCOUNT_NOT_FOUND'
  | 'CUSTOMER_NOT_FOUND'
  | 'CURRENCY_NOT_FOUND'
  | 'EXCHANGE_RATE_NOT_FOUND'
  | 'SHIPMENT_NOT_FOUND'
  | 'INVALID_SHIPMENT_STATE'
  | 'INVOICE_NOT_FOUND'
  | 'INVALID_INVOICE_STATE'
  | 'ALREADY_REVERSED'
  | 'SYNC_DISABLED'
  | 'SYNC_CONFLICT'
  | 'SYNC_FAILED'
  | 'INVALID_IPC_SENDER';

export interface NormalizedError {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

interface DbLikeError {
  code?: unknown;
  errno?: unknown;
  message?: unknown;
}

export function normalizeError(err: unknown): NormalizedError {
  if (err instanceof AppError) {
    return {
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {})
    };
  }

  if (err instanceof ZodError) {
    const issues = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
    return {
      code: 'VALIDATION_ERROR',
      message: 'Input validation failed',
      details: { issues }
    };
  }

  if (typeof err === 'object' && err !== null) {
    const dbErr = err as DbLikeError;
    const rawCode = typeof dbErr.code === 'string' ? dbErr.code : '';
    const rawMsg = typeof dbErr.message === 'string' ? dbErr.message : '';

    // SQLite error codes
    if (rawCode === 'SQLITE_CONSTRAINT_UNIQUE' || rawCode === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      return { code: 'DUPLICATE_ENTRY', message: 'A record with the same unique value already exists' };
    }
    if (rawCode === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return { code: 'HAS_DEPENDENCIES', message: 'Operation violates a relational dependency constraint' };
    }
    if (rawCode === 'SQLITE_CONSTRAINT_CHECK' || rawCode === 'SQLITE_CONSTRAINT_NOTNULL') {
      return { code: 'VALIDATION_ERROR', message: 'Data violates a database integrity constraint' };
    }
    if (rawCode === 'SQLITE_CONSTRAINT') {
      if (rawMsg.includes('UNIQUE') || rawMsg.includes('PRIMARY KEY')) {
        return { code: 'DUPLICATE_ENTRY', message: 'A record with the same unique value already exists' };
      }
      if (rawMsg.includes('FOREIGN KEY')) {
        return { code: 'HAS_DEPENDENCIES', message: 'Operation violates a relational dependency constraint' };
      }
      return { code: 'VALIDATION_ERROR', message: 'Data violates a database integrity constraint' };
    }
    if (rawCode === 'SQLITE_BUSY' || rawCode === 'SQLITE_LOCKED') {
      return { code: 'DATABASE_BUSY', message: 'Database is busy, please retry' };
    }
    if (rawCode === 'SQLITE_READONLY') {
      return { code: 'DATABASE_READONLY', message: 'Database is currently read-only' };
    }

    // PostgreSQL error codes
    if (rawCode === '23505') {
      return { code: 'DUPLICATE_ENTRY', message: 'A record with the same unique value already exists' };
    }
    if (rawCode === '23503') {
      return { code: 'HAS_DEPENDENCIES', message: 'Operation violates a relational dependency constraint' };
    }
    if (rawCode === '23514' || rawCode === '23502') {
      return { code: 'VALIDATION_ERROR', message: 'Data violates a database integrity constraint' };
    }
    if (rawCode === '40001' || rawCode === '40P01') {
      return { code: 'DATABASE_BUSY', message: 'Database transaction conflict, please retry' };
    }
  }

  // Never leak raw SQL, stack traces, or internal details
  return {
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred'
  };
}
