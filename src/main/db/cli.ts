import path from 'node:path';
import { createPostgresKnex, createSqliteKnex } from './knex';
import { initDatabase } from './dbManager';
import { StaticMigrationSource } from './migrations';
import { runInitialSeed } from './seeds/01_initial_seed';

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'migrate';
  const dbUrl = process.env.DATABASE_URL;
  const dbFilePath = process.env.MONEY_LINK_DB_PATH
    ? path.resolve(process.env.MONEY_LINK_DB_PATH)
    : path.resolve(process.cwd(), 'data', 'money-link.db');

  const knex = dbUrl ? createPostgresKnex(dbUrl) : createSqliteKnex(dbFilePath);
  const migrationSource = new StaticMigrationSource();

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
    } else if (command === 'status') {
      const [completed, pending] = await knex.migrate.list({ migrationSource });
      process.stdout.write(`Completed: ${JSON.stringify(completed)}\nPending: ${JSON.stringify(pending)}\n`);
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
