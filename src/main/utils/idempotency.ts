import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import { maskSensitiveValue } from './logger';

export interface IdempotencyOptions {
  key?: string;
  operation: string;
  requestPayload: unknown;
  userId?: number;
  tenantId?: string | null;
  ttlHours?: number;
}

interface IdempotencyRow {
  id: number;
  tenant_id: string;
  user_id: number;
  key: string;
  operation: string;
  request_hash: string;
  status: string;
  response_json: string | null;
  expires_at: string;
  created_at: string;
}

const DEFAULT_TTL_HOURS = 72;

const PII_MASK_KEYS = new Set([
  'nationalid',
  'national_id',
  'verifiednationalid',
  'verified_national_id',
  'phone',
  'verifiedphone',
  'verified_phone'
]);

function canonicalize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => canonicalize(item));
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) {
    if (obj[k] !== undefined) {
      sorted[k] = canonicalize(obj[k]);
    }
  }
  return sorted;
}

function hashPayload(payload: unknown): string {
  const stable = JSON.stringify(canonicalize(payload ?? null));
  return crypto.createHash('sha256').update(stable).digest('hex');
}

function maskPiiForIdempotencyStorage(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => maskPiiForIdempotencyStorage(item));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (PII_MASK_KEYS.has(k.toLowerCase()) && typeof v === 'string') {
      out[k] = maskSensitiveValue(v);
    } else {
      out[k] = maskPiiForIdempotencyStorage(v);
    }
  }
  return out;
}

/**
 * Atomic, tenant+user-scoped idempotent execution inside an active DB transaction.
 * Uses INSERT ... ON CONFLICT DO NOTHING reservation to eliminate TOCTOU races,
 * canonicalizes JSON keys before hashing, enforces TTL expiration, and masks PII
 * before persisting response JSON.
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

  const tenantId = (options.tenantId ?? '').trim();
  const userId = options.userId ?? 0;
  const ttlHours = options.ttlHours ?? DEFAULT_TTL_HOURS;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + ttlHours * 3_600_000).toISOString();
  const requestHash = hashPayload(options.requestPayload);

  // Clean up expired record for this scoped key before attempting reservation
  await trx('idempotency_keys')
    .where({ tenant_id: tenantId, user_id: userId, key })
    .andWhere('expires_at', '<', nowIso)
    .delete();

  // Atomically reserve key
  await trx('idempotency_keys')
    .insert({
      tenant_id: tenantId,
      user_id: userId,
      key,
      operation: options.operation,
      request_hash: requestHash,
      status: 'IN_PROGRESS',
      response_json: null,
      expires_at: expiresAtIso,
      created_at: nowIso
    })
    .onConflict(['tenant_id', 'user_id', 'key'])
    .ignore();

  const existing = await trx<IdempotencyRow>('idempotency_keys')
    .where({ tenant_id: tenantId, user_id: userId, key })
    .first();

  if (!existing) {
    throw new AppError('INTERNAL_ERROR', 'Failed to reserve idempotency key');
  }

  // If the row was already present (not freshly reserved by this call)
  if (existing.status === 'COMPLETED') {
    if (existing.operation !== options.operation || existing.request_hash !== requestHash) {
      throw new AppError(
        'DUPLICATE_IDEMPOTENCY_KEY',
        'Idempotency key was already used with a different request payload'
      );
    }
    return JSON.parse(existing.response_json ?? 'null') as T;
  }

  // Another concurrent request owns this IN_PROGRESS key
  if (existing.created_at !== nowIso || existing.operation !== options.operation || existing.request_hash !== requestHash) {
    if (existing.operation !== options.operation || existing.request_hash !== requestHash) {
      throw new AppError(
        'DUPLICATE_IDEMPOTENCY_KEY',
        'Idempotency key was already used with a different request payload'
      );
    }
    throw new AppError('DATABASE_BUSY', 'An identical request is currently in progress');
  }

  const result = await fn();

  const storedCopy = maskPiiForIdempotencyStorage(result);
  await trx('idempotency_keys')
    .where({ id: existing.id })
    .update({
      status: 'COMPLETED',
      response_json: JSON.stringify(storedCopy)
    });

  return result;
}
