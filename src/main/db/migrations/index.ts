import type { Knex } from 'knex';
import * as initialSchema from './20261223000100_initial_schema';
import * as syncAndLedgerHardening from './20261223000200_sync_and_ledger_hardening';
import * as hardeningAndSequences from './20261224000300_hardening_and_sequences';

const MIGRATIONS: Record<string, Knex.Migration> = {
  '20261223000100_initial_schema': initialSchema,
  '20261223000200_sync_and_ledger_hardening': syncAndLedgerHardening,
  '20261224000300_hardening_and_sequences': hardeningAndSequences
};

/**
 * Bundle-safe static MigrationSource for Electron/Webpack/esbuild/tsc builds
 * (follows APP_BLUEPRINT.md §3.3 — never relies on filesystem scanning at runtime).
 */
export class StaticMigrationSource implements Knex.MigrationSource<string> {
  getMigrations(): Promise<string[]> {
    return Promise.resolve(Object.keys(MIGRATIONS).sort());
  }

  getMigrationName(migration: string): string {
    return migration;
  }

  getMigration(migration: string): Promise<Knex.Migration> {
    const found = MIGRATIONS[migration];
    if (!found) {
      return Promise.reject(new Error(`Unknown migration: ${migration}`));
    }
    return Promise.resolve(found);
  }
}
