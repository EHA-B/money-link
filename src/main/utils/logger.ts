const REDACTED_KEYS = new Set([
  'password',
  'password_hash',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'secret',
  'apikey',
  'api_key',
  'authorization',
  'credential'
]);

const MASKED_KEYS = new Set([
  'national_id',
  'nationalid',
  'verified_national_id',
  'verifiednationalid'
]);

export function maskSensitiveValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 4) {
    return '****';
  }
  return `${'*'.repeat(trimmed.length - 4)}${trimmed.slice(-4)}`;
}

export function sanitizeForLog(input: unknown): unknown {
  if (input === null || input === undefined) {
    return input;
  }
  if (typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeForLog(item));
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (REDACTED_KEYS.has(lower)) {
        out[key] = '[REDACTED]';
      } else if (MASKED_KEYS.has(lower) && typeof val === 'string') {
        out[key] = maskSensitiveValue(val);
      } else {
        out[key] = sanitizeForLog(val);
      }
    }
    return out;
  }
  return '[UNSERIALIZABLE]';
}

export function stripSecretsForAudit(input: unknown): Record<string, unknown> | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { value: sanitizeForLog(input) };
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      continue;
    }
    if (MASKED_KEYS.has(key.toLowerCase()) && typeof val === 'string') {
      out[key] = maskSensitiveValue(val);
    } else if (typeof val === 'object' && val !== null) {
      out[key] = sanitizeForLog(val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

export type LogLevel = 'info' | 'warn' | 'error';

export const logger = {
  info(event: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = { level: 'info', event, ts: new Date().toISOString(), ...(meta ? { meta: sanitizeForLog(meta) } : {}) };
    process.stdout.write(`${JSON.stringify(entry)}\n`);
  },
  warn(event: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = { level: 'warn', event, ts: new Date().toISOString(), ...(meta ? { meta: sanitizeForLog(meta) } : {}) };
    process.stderr.write(`${JSON.stringify(entry)}\n`);
  },
  error(event: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = { level: 'error', event, ts: new Date().toISOString(), ...(meta ? { meta: sanitizeForLog(meta) } : {}) };
    process.stderr.write(`${JSON.stringify(entry)}\n`);
  }
};
