import type { Knex } from 'knex';
import path from 'node:path';
import { applySqlitePragmasAsync } from './src/main/db/dialect';
import { StaticMigrationSource } from './src/main/db/migrations';

const defaultSqliteFile = process.env.MONEY_LINK_DB_PATH
  ? path.resolve(process.env.MONEY_LINK_DB_PATH)
  : path.resolve(process.cwd(), 'data', 'money-link.db');

const config: Record<string, Knex.Config> = {
  development: {
    client: 'sqlite3',
    connection: {
      filename: defaultSqliteFile
    },
    useNullAsDefault: true,
    pool: {
      min: 1,
      max: 1,
      afterCreate: (conn: unknown, done: (err?: Error | null, conn?: unknown) => void) => {
        applySqlitePragmasAsync(conn, false).then(
          () => done(null, conn),
          (err: unknown) => done(err instanceof Error ? err : new Error(String(err)), conn)
        );
      }
    },
    migrations: {
      migrationSource: new StaticMigrationSource(),
      tableName: 'knex_migrations'
    }
  },
  postgres: {
    client: 'pg',
    connection: process.env.DATABASE_URL ?? {
      host: process.env.PGHOST ?? 'localhost',
      port: Number(process.env.PGPORT ?? 5432),
      user: process.env.PGUSER ?? 'postgres',
      password: process.env.PGPASSWORD ?? '',
      database: process.env.PGDATABASE ?? 'money_link'
    },
    pool: {
      min: 2,
      max: 10
    },
    migrations: {
      migrationSource: new StaticMigrationSource(),
      tableName: 'knex_migrations'
    }
  }
};

export default config;
