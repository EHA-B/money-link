import { describe, expect, it } from 'vitest';
import { initDatabase } from '../src/main/db/dbManager';
import { createSqliteKnex } from '../src/main/db/knex';
import { runInitialSeed } from '../src/main/db/seeds/01_initial_seed';

describe('Database migrations and seeds', () => {
  it('runs all migrations, enforces foreign_keys, passes integrity_check, and seeds idempotently', async () => {
    const db = createSqliteKnex(':memory:');
    try {
      await initDatabase(db, {
        seedOptions: {
          initialAdminUsername: 'admin',
          initialAdminPassword: 'StrongPassword!1'
        }
      });

      const expectedTables = [
        'users', 'roles', 'permissions', 'user_roles', 'role_permissions',
        'customers', 'external_partners', 'currencies', 'exchange_rates',
        'partner_accounts', 'partner_account_transactions',
        'transfer_statuses', 'transfers', 'transfer_status_history', 'transfer_deliveries',
        'financial_categories', 'transfer_charges', 'cashboxes', 'cashbox_transactions',
        'shipment_statuses', 'shipments', 'shipment_status_history',
        'invoices', 'invoice_items', 'notifications', 'audit_logs', 'partner_fee_rules',
        'idempotency_keys', 'app_settings', 'sync_outbox', 'sync_state', 'sync_conflicts'
      ];

      for (const table of expectedTables) {
        expect(await db.schema.hasTable(table), `missing table ${table}`).toBe(true);
      }

      const fkRows = await db.raw('PRAGMA foreign_keys;');
      const fkRow = Array.isArray(fkRows) ? fkRows[0] : fkRows?.rows?.[0];
      expect(Number(fkRow?.foreign_keys)).toBe(1);

      const intRows = await db.raw('PRAGMA integrity_check;');
      const intRow = Array.isArray(intRows) ? intRows[0] : intRows?.rows?.[0];
      expect(intRow?.integrity_check).toBe('ok');

      // Re-run seed to confirm idempotency
      await runInitialSeed(db);

      const tsCount = await db('transfer_statuses').count<{ cnt: number }>('* as cnt').first();
      const ssCount = await db('shipment_statuses').count<{ cnt: number }>('* as cnt').first();
      const userCount = await db('users').count<{ cnt: number }>('* as cnt').first();
      expect(Number(tsCount?.cnt)).toBe(6);
      expect(Number(ssCount?.cnt)).toBe(9);
      expect(Number(userCount?.cnt)).toBe(1);
    } finally {
      await db.destroy();
    }
  });
});
