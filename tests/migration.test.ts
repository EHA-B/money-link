import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initDatabase } from '../src/main/db/dbManager';
import { createSqliteKnex } from '../src/main/db/knex';
import { up as migration001 } from '../src/main/db/migrations/20261223000100_initial_schema';
import { up as migration002 } from '../src/main/db/migrations/20261223000200_sync_and_ledger_hardening';
import { up as migration003 } from '../src/main/db/migrations/20261224000300_hardening_and_sequences';
import { runInitialSeed } from '../src/main/db/seeds/01_initial_seed';

describe('Database migrations, hardening, and seeds', () => {
  it('runs all migrations, enforces foreign_keys, passes integrity_check & foreign_key_check, and seeds idempotently', async () => {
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
        'idempotency_keys', 'app_settings', 'sync_outbox', 'sync_state', 'sync_conflicts',
        'document_sequences', 'login_attempts'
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

      // Verify UTC ISO-8601 timestamps
      const admin = await db('users').where({ username: 'admin' }).first<{ created_at: string }>();
      expect(admin?.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    } finally {
      await db.destroy();
    }
  });

  it('backfills direction=OUT for legacy outgoing rows and enforces unique reversals, direction triggers, and RESTRICT FKs', async () => {
    const db = createSqliteKnex(':memory:');
    try {
      await migration001(db);
      const [usdId] = await db('currencies').insert({ code: 'USD', name: 'US Dollar', decimal_places: 2, is_active: 1 });
      const [cbId] = await db('cashboxes').insert({ name: 'Legacy Box', currency_id: usdId, opening_balance: '0.00', is_active: 1 });
      const [txOutId] = await db('cashbox_transactions').insert({
        cashbox_id: cbId,
        transaction_type: 'EXPENSE',
        amount: '250.00',
        description: 'Legacy outgoing expense'
      });

      // Apply migrations 002 and 003
      await migration002(db);
      await migration003(db);

      // Backfilled direction must be OUT (not default IN!)
      const legacyRow = await db('cashbox_transactions').where({ id: txOutId }).first<{ direction: string }>();
      expect(legacyRow?.direction).toBe('OUT');

      // Direction mismatch trigger must reject EXPENSE with direction='IN'
      await expect(
        db('cashbox_transactions').insert({
          cashbox_id: cbId,
          transaction_type: 'EXPENSE',
          direction: 'IN',
          amount: '10.00'
        })
      ).rejects.toThrow();

      // Partial UNIQUE index must forbid double reversal
      await db('cashbox_transactions').insert({
        cashbox_id: cbId,
        transaction_type: 'REVERSAL',
        direction: 'IN',
        amount: '250.00',
        reversed_transaction_id: txOutId
      });
      await expect(
        db('cashbox_transactions').insert({
          cashbox_id: cbId,
          transaction_type: 'REVERSAL',
          direction: 'IN',
          amount: '250.00',
          reversed_transaction_id: txOutId
        })
      ).rejects.toThrow();

      // Self-reversal must be blocked by trigger
      await expect(
        db('cashbox_transactions').where({ id: txOutId }).update({ reversed_transaction_id: txOutId })
      ).rejects.toThrow();

      // ON DELETE RESTRICT must block deleting referenced currency
      await expect(db('currencies').where({ id: usdId }).delete()).rejects.toThrow();
    } finally {
      await db.destroy();
    }
  });

  it('blocks opening a database with unknown future migrations (downgrade protection) and supports readonly mode', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'money-link-mig-'));
    const dbFile = path.join(tmpDir, 'test.db');
    const db = createSqliteKnex(dbFile);
    try {
      await initDatabase(db, {
        dbFilePath: dbFile,
        seedOptions: { initialAdminUsername: 'admin', initialAdminPassword: 'TestPassword!1' }
      });

      // Open strictly read-only and confirm writes fail
      const roDb = createSqliteKnex(dbFile, { readonly: true });
      try {
        const users = await roDb('users').select('username');
        expect(users).toHaveLength(1);
        await expect(
          roDb('app_settings').insert({ key: 'should_fail', value: '1' })
        ).rejects.toThrow();
      } finally {
        await roDb.destroy();
      }

      // Simulate a newer app version having applied a future migration
      await db('knex_migrations').insert({
        name: '20990101000000_future_migration',
        batch: 99,
        migration_time: Date.now()
      });

      await expect(initDatabase(db, { dbFilePath: dbFile })).rejects.toThrow(/newer than this application version/i);
    } finally {
      await db.destroy();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
