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

export async function readAppliedMigrationsReadOnly(knex: Knex): Promise<string[]> {
  if (isSqlite(knex)) {
    const tblRes = await knex.raw(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'knex_migrations'"
    );
    const tblRows = Array.isArray(tblRes) ? tblRes : (tblRes?.rows ?? []);
    if (tblRows.length === 0) {
      return [];
    }
  } else {
    const exists = await knex.schema.hasTable('knex_migrations');
    if (!exists) return [];
  }

  const rows = await knex<{ name: string }>('knex_migrations')
    .select('name')
    .orderBy('id', 'asc');
  return rows.map((r) => String(r.name));
}

/**
 * Boots the database safely:
 * 1. Inspects applied migrations read-only (never writes DDL before backup).
 * 2. Blocks downgrade if DB contains migrations unknown to this app version.
 * 3. If SQLite file exists and has pending migrations, creates a pre-migration backup.
 * 4. Runs static Knex migrations to latest.
 * 5. Runs idempotent seeds atomically.
 * 6. Verifies SQLite PRAGMA foreign_keys = ON, integrity_check = ok, and foreign_key_check = 0 rows.
 */
export async function initDatabase(knex: Knex, options: InitDatabaseOptions = {}): Promise<void> {
  const migrationSource = new StaticMigrationSource();
  const knownMigrations = await migrationSource.getMigrations();
  const knownSet = new Set(knownMigrations);

  // Read-only migration inspection & downgrade check
  const applied = await readAppliedMigrationsReadOnly(knex);
  const unknownApplied = applied.filter((name) => !knownSet.has(name));
  if (unknownApplied.length > 0) {
    throw new Error(
      `Database schema version is newer than this application version (unknown migrations: ${unknownApplied.join(', ')})`
    );
  }

  const appliedSet = new Set(applied);
  const pending = knownMigrations.filter((name) => !appliedSet.has(name));

  // Pre-migration backup for file-based SQLite databases (before any DDL runs)
  if (
    isSqlite(knex) &&
    options.dbFilePath &&
    options.dbFilePath !== ':memory:' &&
    fs.existsSync(options.dbFilePath) &&
    options.backupDir &&
    pending.length > 0
  ) {
    fs.mkdirSync(options.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(options.backupDir, `pre-migrate-${stamp}.db`);
    await knex.raw('VACUUM INTO ?', [target]);
    logger.info('db.pre_migrate_backup_created', { target, pendingCount: pending.length });
  }

  // Run migrations
  await knex.migrate.latest({ migrationSource });

  // Run idempotent seeds inside a single atomic transaction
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

    const fkCheckResult = await knex.raw('PRAGMA foreign_key_check;');
    const fkCheckRows = Array.isArray(fkCheckResult) ? fkCheckResult : (fkCheckResult?.rows ?? []);
    if (fkCheckRows.length > 0) {
      throw new Error(`SQLite foreign_key_check failed with ${fkCheckRows.length} violation(s)`);
    }
  }
}
