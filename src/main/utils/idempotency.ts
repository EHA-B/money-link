import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';

export interface IdempotencyOptions {
  key?: string;
  operation: string;
  requestPayload: unknown;
}

interface IdempotencyRow {
  id: number;
  key: string;
  operation: string;
  request_hash: string;
  response_json: string;
  created_at: string;
}

function hashPayload(payload: unknown): string {
  const stable = JSON.stringify(payload ?? null);
  return crypto.createHash('sha256').update(stable).digest('hex');
}

/**
 * Ensures idempotent execution inside an active DB transaction (Rule 31).
 * If no key is provided, executes `fn` directly.
 */
export async function runIdempotent<T>(
  trx: Knex.Transaction,
  options: IdempotencyOptions,
  fn: () => Promise<T>
): Promise<T> {
  const key = options.key?.trim();
  if (!key) {
    return fn();
  }

  const requestHash = hashPayload(options.requestPayload);
  const existing = await trx<IdempotencyRow>('idempotency_keys')
    .where({ key })
    .first();

  if (existing) {
    if (existing.operation !== options.operation || existing.request_hash !== requestHash) {
      throw new AppError(
        'DUPLICATE_IDEMPOTENCY_KEY',
        'Idempotency key was already used with a different request payload'
      );
    }
    return JSON.parse(existing.response_json) as T;
  }

  const result = await fn();

  await trx('idempotency_keys').insert({
    key,
    operation: options.operation,
    request_hash: requestHash,
    response_json: JSON.stringify(result),
    created_at: new Date().toISOString()
  });

  return result;
}
