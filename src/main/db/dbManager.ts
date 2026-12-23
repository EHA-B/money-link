import type { Knex } from 'knex';
import fs from 'node:fs';
import path from 'node:path';
import { isSqlite } from './dialect';
import { StaticMigrationSource } from './migrations';
import { runInitialSeed, type SeedOptions } from './seeds/01_initial_seed';
import { logger } from '../utils/logger';

export interface InitDatabaseOptions {
  dbFilePath?: string;
  backupDir?: string;
  seedOptions?: SeedOptions;
  skipSeed?: boolean;
}

/**
 * Boots the database safely (APP_BLUEPRINT.md §3.1 & §7.3):
 * 1. If SQLite file exists and has pending migrations, create a pre-migration backup.
 * 2. Run static Knex migrations to latest.
 * 3. Run idempotent seeds.
 * 4. Verify SQLite PRAGMA foreign_keys = ON and PRAGMA integrity_check = ok.
 */
export async function initDatabase(knex: Knex, options: InitDatabaseOptions = {}): Promise<void> {
  const migrationSource = new StaticMigrationSource();

  // Pre-migration backup for file-based SQLite databases
  if (
    isSqlite(knex) &&
    options.dbFilePath &&
    options.dbFilePath !== ':memory:' &&
    fs.existsSync(options.dbFilePath) &&
    options.backupDir
  ) {
    const [, pending] = await knex.migrate.list({ migrationSource });
    if (Array.isArray(pending) && pending.length > 0) {
      fs.mkdirSync(options.backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const target = path.join(options.backupDir, `pre-migrate-${stamp}.db`);
      await knex.raw('VACUUM INTO ?', [target]);
      logger.info('db.pre_migrate_backup_created', { target, pendingCount: pending.length });
    }
  }

  // Run migrations
  await knex.migrate.latest({ migrationSource });

  // Run idempotent seeds
  if (!options.skipSeed) {
    await runInitialSeed(knex, options.seedOptions);
  }

  // Verify SQLite health
  if (isSqlite(knex)) {
    const fkResult = await knex.raw('PRAGMA foreign_keys;');
    const fkRow = Array.isArray(fkResult) ? fkResult[0] : fkResult?.rows?.[0];
    if (Number(fkRow?.foreign_keys ?? 0) !== 1) {
      throw new Error('SQLite foreign_keys PRAGMA is not enabled');
    }

    const integrityResult = await knex.raw('PRAGMA integrity_check;');
    const integrityRow = Array.isArray(integrityResult) ? integrityResult[0] : integrityResult?.rows?.[0];
    const integrityVal = String(integrityRow?.integrity_check ?? '');
    if (integrityVal !== 'ok') {
      throw new Error(`SQLite integrity_check failed: ${integrityVal}`);
    }
  }
}
