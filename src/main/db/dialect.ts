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

/**
 * Applies mandatory SQLite PRAGMAs sequentially via sqlite3 callback API (Rules 26-28).
 * Skips WAL mode for `:memory:` databases where SQLite doesn't support WAL.
 */
export async function applySqlitePragmasAsync(rawConn: unknown, isMemory = false): Promise<void> {
  const conn = rawConn as SqliteConnectionLike;
  await runPragma(conn, 'PRAGMA foreign_keys = ON;');
  if (!isMemory) {
    await runPragma(conn, 'PRAGMA journal_mode = WAL;');
  }
  await runPragma(conn, 'PRAGMA busy_timeout = 5000;');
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
 * and retries bounded times on transient SQLITE_BUSY (Rules 10, 29, 38).
 * On PostgreSQL: delegates directly to MVCC-backed `knex.transaction`.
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
        await sleep(50 * attempt);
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
