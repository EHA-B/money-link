import fs from 'node:fs';
import path from 'node:path';
import { createPostgresKnex, createSqliteKnex } from './knex';
import { initDatabase, readAppliedMigrationsReadOnly } from './dbManager';
import { StaticMigrationSource } from './migrations';
import { runInitialSeed } from './seeds/01_initial_seed';

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'migrate';
  const dbUrl = process.env.DATABASE_URL;
  const dbFilePath = process.env.MONEY_LINK_DB_PATH
    ? path.resolve(process.env.MONEY_LINK_DB_PATH)
    : path.resolve(process.cwd(), 'data', 'money-link.db');

  const migrationSource = new StaticMigrationSource();

  if (command === 'status') {
    const known = await migrationSource.getMigrations();
    if (!dbUrl && !fs.existsSync(dbFilePath)) {
      process.stdout.write(`Completed: []\nPending: ${JSON.stringify(known)}\n`);
      return;
    }
    const statusKnex = dbUrl
      ? createPostgresKnex(dbUrl)
      : createSqliteKnex(dbFilePath, { readonly: true });
    try {
      const completed = await readAppliedMigrationsReadOnly(statusKnex);
      const completedSet = new Set(completed);
      const pending = known.filter((m) => !completedSet.has(m));
      process.stdout.write(`Completed: ${JSON.stringify(completed)}\nPending: ${JSON.stringify(pending)}\n`);
    } finally {
      await statusKnex.destroy();
    }
    return;
  }

  const knex = dbUrl ? createPostgresKnex(dbUrl) : createSqliteKnex(dbFilePath);

  try {
    if (command === 'migrate') {
      await initDatabase(knex, {
        dbFilePath: dbUrl ? undefined : dbFilePath,
        backupDir: dbUrl ? undefined : path.resolve(process.cwd(), 'backups'),
        skipSeed: true
      });
      process.stdout.write('Migrations complete.\n');
    } else if (command === 'seed') {
      await runInitialSeed(knex);
      process.stdout.write('Seed complete.\n');
    } else {
      throw new Error(`Unknown db CLI command: ${command}`);
    }
  } finally {
    await knex.destroy();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
