import type { Knex } from 'knex';
import { createBackendContainer, type BackendContainer } from '../src/main/container';
import { initDatabase } from '../src/main/db/dbManager';
import { createSqliteKnex } from '../src/main/db/knex';

export interface TestContext {
  db: Knex;
  container: BackendContainer;
  usdId: number;
  eurId: number;
  yerId: number;
  cleanup: () => Promise<void>;
}

export async function setupTestContext(): Promise<TestContext> {
  process.env.NODE_ENV = 'test';
  const db = createSqliteKnex(':memory:');
  await initDatabase(db, {
    seedOptions: {
      initialAdminUsername: 'admin',
      initialAdminPassword: 'TestPassword!123'
    }
  });

  const container = createBackendContainer(db);
  await container.services.auth.login({
    username: 'admin',
    password: 'TestPassword!123'
  });

  const currencies = await container.services.reference.listCurrencies();
  const usd = currencies.find((c) => c.code === 'USD');
  const eur = currencies.find((c) => c.code === 'EUR');
  const yer = currencies.find((c) => c.code === 'YER');
  if (!usd || !eur || !yer) {
    throw new Error('Seeded currencies USD/EUR/YER missing');
  }

  return {
    db,
    container,
    usdId: usd.id,
    eurId: eur.id,
    yerId: yer.id,
    cleanup: async () => {
      await db.destroy();
    }
  };
}
