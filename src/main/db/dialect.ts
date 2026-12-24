import type { Knex } from 'knex';

const sqliteWriteLocks = new WeakMap<Knex, Promise<void>>();

export function isSqlite(knex: Knex): boolean {
  const clientName = String(knex.client.config.client ?? '').toLowerCase();
  return clientName.includes('sqlite');
}

export function isPostgres(knex: Knex): boolean {
  const clientName = String(knex.client.config.client ?? '').toLowerCase();
  return clientName === 'pg' || clientName.includes('postgres');
}

interface SqliteConnectionLike {
  run?: (sql: string, cb?: (err?: Error | null) => void) => void;
  get?: (sql: string, cb?: (err: Error | null, row?: Record<string, unknown>) => void) => void;
}

export interface SqlitePragmaOptions {
  isMemory?: boolean;
  readonly?: boolean;
}

function runPragma(conn: SqliteConnectionLike, sql: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof conn.run !== 'function') {
      reject(new Error('SQLite connection does not support run()'));
      return;
    }
    conn.run(sql, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function getPragma(conn: SqliteConnectionLike, sql: string): Promise<Record<string, unknown> | undefined> {
  return new Promise((resolve, reject) => {
    if (typeof conn.get !== 'function') {
      resolve(undefined);
      return;
    }
    conn.get(sql, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

/**
 * Applies mandatory SQLite PRAGMAs sequentially in the correct order:
 * 1. `busy_timeout = 5000` FIRST so subsequent PRAGMAs (including WAL) wait instead of failing immediately.
 * 2. If `readonly`: enable `query_only = ON` and skip WAL/synchronous writes.
 * 3. Otherwise: `journal_mode = WAL` (file DBs only), `foreign_keys = ON`, `synchronous = FULL`.
 * 4. Verify actual effective PRAGMA values.
 */
export async function applySqlitePragmasAsync(
  rawConn: unknown,
  options: boolean | SqlitePragmaOptions = false
): Promise<void> {
  const opts: SqlitePragmaOptions = typeof options === 'boolean' ? { isMemory: options } : options;
  const isMemory = Boolean(opts.isMemory);
  const readonly = Boolean(opts.readonly);
  const conn = rawConn as SqliteConnectionLike;

  await runPragma(conn, 'PRAGMA busy_timeout = 5000;');
  const busyRow = await getPragma(conn, 'PRAGMA busy_timeout;');
  if (busyRow && Number(busyRow.timeout ?? busyRow.busy_timeout ?? 0) < 5000) {
    throw new Error(`SQLite busy_timeout PRAGMA verification failed: ${JSON.stringify(busyRow)}`);
  }

  if (readonly) {
    await runPragma(conn, 'PRAGMA query_only = ON;');
    return;
  }

  if (!isMemory) {
    await runPragma(conn, 'PRAGMA journal_mode = WAL;');
    const jmRow = await getPragma(conn, 'PRAGMA journal_mode;');
    if (jmRow && String(jmRow.journal_mode ?? '').toLowerCase() !== 'wal') {
      throw new Error(`SQLite journal_mode=WAL verification failed: ${JSON.stringify(jmRow)}`);
    }
  }

  await runPragma(conn, 'PRAGMA foreign_keys = ON;');
  const fkRow = await getPragma(conn, 'PRAGMA foreign_keys;');
  if (fkRow && Number(fkRow.foreign_keys ?? 0) !== 1) {
    throw new Error('SQLite foreign_keys=ON verification failed');
  }

  await runPragma(conn, 'PRAGMA synchronous = FULL;');
}

function isBusyError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = String((err as { code?: unknown }).code ?? '');
  return code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED' || code === '40001';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a serialized atomic write transaction.
 * On SQLite: acquires a per-Knex FIFO mutex so concurrent IPC writes never interleave,
 * uses BEGIN IMMEDIATE (configured in createSqliteKnex), and retries bounded times with jitter.
 * On PostgreSQL: delegates directly to MVCC-backed `knex.transaction` with retry on serialization failure.
 */
export async function withWriteTransaction<T>(
  knex: Knex,
  fn: (trx: Knex.Transaction) => Promise<T>,
  maxRetries = 3
): Promise<T> {
  const runWithRetry = async (): Promise<T> => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        return await knex.transaction(async (trx) => fn(trx));
      } catch (err) {
        lastError = err;
        if (!isBusyError(err) || attempt === maxRetries) {
          throw err;
        }
        const jitter = Math.floor(Math.random() * 25);
        await sleep(50 * attempt + jitter);
      }
    }
    throw lastError;
  };

  if (!isSqlite(knex)) {
    return runWithRetry();
  }

  const previous = sqliteWriteLocks.get(knex) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.then(() => current);
  sqliteWriteLocks.set(knex, chained);

  await previous;
  try {
    return await runWithRetry();
  } finally {
    releaseCurrent();
  }
}
