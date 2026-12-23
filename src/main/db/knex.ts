import knexFactory, { type Knex } from 'knex';
import fs from 'node:fs';
import path from 'node:path';
import { applySqlitePragmasAsync } from './dialect';

export function createSqliteKnex(filename: string): Knex {
  const isMemory = filename === ':memory:';
  if (!isMemory) {
    fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  }

  return knexFactory({
    client: 'sqlite3',
    connection: {
      filename: isMemory ? ':memory:' : path.resolve(filename)
    },
    useNullAsDefault: true,
    pool: {
      min: 1,
      max: 1,
      afterCreate: (conn: unknown, done: (err?: Error | null, conn?: unknown) => void) => {
        applySqlitePragmasAsync(conn, isMemory).then(
          () => done(null, conn),
          (err: unknown) => done(err instanceof Error ? err : new Error(String(err)), conn)
        );
      }
    }
  });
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
