import knexFactory, { type Knex } from 'knex';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../shared/errors';
import { applySqlitePragmasAsync } from './dialect';

export interface SqliteKnexOptions {
  readonly?: boolean;
}

interface Sqlite3ClientInternal {
  driver: {
    OPEN_READONLY: number;
    Database: new (filename: string, mode: number, cb: (err?: Error | null) => void) => unknown;
  };
  connectionSettings: { filename: string };
  acquireRawConnection: () => Promise<unknown>;
  transaction: (
    container: unknown,
    config: unknown,
    outerTx: unknown
  ) => { begin?: (conn: unknown) => Promise<unknown>; query: (conn: unknown, sql: string) => Promise<unknown> };
}

export function createSqliteKnex(filename: string, options: SqliteKnexOptions = {}): Knex {
  const isMemory = filename === ':memory:';
  const readonly = Boolean(options.readonly);
  const resolved = isMemory ? ':memory:' : path.resolve(filename);

  if (readonly) {
    if (!isMemory && !fs.existsSync(resolved)) {
      throw new AppError('NOT_FOUND', `SQLite database file not found: ${resolved}`);
    }
  } else if (!isMemory) {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const instance = knexFactory({
    client: 'sqlite3',
    connection: {
      filename: resolved
    },
    useNullAsDefault: true,
    pool: {
      min: readonly ? 0 : 1,
      max: 1,
      afterCreate: (conn: unknown, done: (err?: Error | null, conn?: unknown) => void) => {
        applySqlitePragmasAsync(conn, { isMemory, readonly }).then(
          () => done(null, conn),
          (err: unknown) => done(err instanceof Error ? err : new Error(String(err)), conn)
        );
      }
    }
  });

  const client = instance.client as unknown as Sqlite3ClientInternal;

  if (readonly) {
    // Knex's built-in sqlite3 acquireRawConnection ALWAYS ORs OPEN_READWRITE | OPEN_CREATE.
    // Override it so backup inspection and status checks never touch or create files.
    client.acquireRawConnection = () =>
      new Promise((resolve, reject) => {
        const db = new client.driver.Database(
          client.connectionSettings.filename,
          client.driver.OPEN_READONLY,
          (err) => {
            if (err) return reject(err);
            resolve(db);
          }
        );
      });
  } else {
    // Replace top-level SQLite BEGIN; (DEFERRED) with BEGIN IMMEDIATE; so write locks are
    // acquired up front and respect PRAGMA busy_timeout = 5000 instead of failing immediately.
    const origTransaction = client.transaction.bind(client);
    client.transaction = (container: unknown, config: unknown, outerTx: unknown) => {
      const tx = origTransaction(container, config, outerTx);
      if (!outerTx && typeof tx.begin === 'function') {
        tx.begin = (conn: unknown) => tx.query(conn, 'BEGIN IMMEDIATE;');
      }
      return tx;
    };
  }

  return instance;
}

export function createPostgresKnex(connectionString: string): Knex {
  return knexFactory({
    client: 'pg',
    connection: connectionString,
    pool: {
      min: 2,
      max: 10
    }
  });
}
