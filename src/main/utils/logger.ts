import fs from 'node:fs';
import path from 'node:path';

const REDACTED_KEYS = new Set([
  'password',
  'password_hash',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'bearertoken',
  'bearer_token',
  'secret',
  'apikey',
  'api_key',
  'authorization',
  'credential',
  'passphrase',
  'privatekey',
  'private_key'
]);

const MASKED_KEYS = new Set([
  'national_id',
  'nationalid',
  'verified_national_id',
  'verifiednationalid',
  'phone',
  'verified_phone',
  'verifiedphone'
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

interface FileLogConfig {
  dir: string;
  maxFiles: number;
  lastCleanupDate: string | null;
}

let fileLogConfig: FileLogConfig | null = null;

/**
 * Configures daily rotating JSON-lines file logging (e.g. inside Electron `app.getPath('logs')`).
 */
export function configureFileLogging(logDir: string, options?: { maxFiles?: number }): void {
  if (process.env.NODE_ENV === 'test') return;
  const maxFiles = Math.max(1, options?.maxFiles ?? 14);
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fileLogConfig = { dir: logDir, maxFiles, lastCleanupDate: null };
  } catch {
    fileLogConfig = null;
  }
}

function writeLogLine(level: LogLevel, line: string): void {
  if (level === 'info') {
    process.stdout.write(line);
  } else {
    process.stderr.write(line);
  }

  if (!fileLogConfig) return;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const filePath = path.join(fileLogConfig.dir, `money-link-${today}.log`);
    fs.appendFileSync(filePath, line, 'utf8');

    if (fileLogConfig.lastCleanupDate !== today) {
      fileLogConfig.lastCleanupDate = today;
      const files = fs
        .readdirSync(fileLogConfig.dir)
        .filter((f) => /^money-link-\d{4}-\d{2}-\d{2}\.log$/.test(f))
        .sort();
      while (files.length > fileLogConfig.maxFiles) {
        const oldest = files.shift();
        if (oldest) {
          fs.unlinkSync(path.join(fileLogConfig.dir, oldest));
        }
      }
    }
  } catch {
    // Logging must never crash the main process
  }
}

export const logger = {
  info(event: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = { level: 'info', event, ts: new Date().toISOString(), ...(meta ? { meta: sanitizeForLog(meta) } : {}) };
    writeLogLine('info', `${JSON.stringify(entry)}\n`);
  },
  warn(event: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = { level: 'warn', event, ts: new Date().toISOString(), ...(meta ? { meta: sanitizeForLog(meta) } : {}) };
    writeLogLine('warn', `${JSON.stringify(entry)}\n`);
  },
  error(event: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === 'test') return;
    const entry = { level: 'error', event, ts: new Date().toISOString(), ...(meta ? { meta: sanitizeForLog(meta) } : {}) };
    writeLogLine('error', `${JSON.stringify(entry)}\n`);
  }
};
