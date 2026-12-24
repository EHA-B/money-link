import type { Knex } from 'knex';

function isSqliteClient(knex: Knex): boolean {
  return String(knex.client.config.client ?? '').toLowerCase().includes('sqlite');
}

function nowDefault(knex: Knex, sqlite: boolean) {
  return sqlite ? knex.raw("(strftime('%Y-%m-%dT%H:%M:%fZ','now'))") : knex.fn.now();
}

const LEGACY_TIMESTAMP_COLUMNS: ReadonlyArray<{ table: string; columns: ReadonlyArray<string> }> = [
  { table: 'users', columns: ['created_at', 'updated_at'] },
  { table: 'roles', columns: ['created_at'] },
  { table: 'customers', columns: ['created_at', 'updated_at'] },
  { table: 'external_partners', columns: ['created_at', 'updated_at'] },
  { table: 'currencies', columns: ['created_at'] },
  { table: 'exchange_rates', columns: ['effective_at', 'created_at'] },
  { table: 'partner_accounts', columns: ['created_at'] },
  { table: 'partner_account_transactions', columns: ['created_at'] },
  { table: 'transfers', columns: ['created_at', 'updated_at'] },
  { table: 'transfer_status_history', columns: ['created_at'] },
  { table: 'transfer_deliveries', columns: ['delivered_at', 'created_at'] },
  { table: 'transfer_charges', columns: ['created_at'] },
  { table: 'cashboxes', columns: ['created_at'] },
  { table: 'cashbox_transactions', columns: ['created_at'] },
  { table: 'shipments', columns: ['created_at', 'updated_at'] },
  { table: 'shipment_status_history', columns: ['created_at'] },
  { table: 'invoices', columns: ['invoice_date', 'created_at'] },
  { table: 'notifications', columns: ['created_at'] },
  { table: 'audit_logs', columns: ['created_at'] },
  { table: 'partner_fee_rules', columns: ['created_at'] },
  { table: 'app_settings', columns: ['updated_at'] },
  { table: 'sync_outbox', columns: ['created_at', 'synced_at'] },
  { table: 'sync_state', columns: ['last_pushed_at', 'last_pulled_at', 'updated_at'] },
  { table: 'sync_conflicts', columns: ['resolved_at', 'created_at'] }
];

/**
 * Migration 000300:
 * - Idempotent direction backfill & unique partial reversal indexes (heals pre-existing DBs)
 * - Normalizes legacy SQLite space-separated timestamps to UTC ISO-8601
 * - Enforces ledger (transaction_type, direction) consistency and forbids self-reversals
 * - Adds cashbox_transactions.transfer_group_id for atomic dual-leg internal transfer reversals
 * - Adds partner_account_transactions.linked_cashbox_transaction_id for atomic settlement reversals
 * - Adds users.must_change_password flag
 * - Upgrades idempotency_keys to scoped (tenant_id, user_id, key) with status & expires_at TTL
 * - Creates document_sequences for collision-free sequential numbering (TR-2026-00001)
 * - Creates login_attempts for DB-persisted brute-force lockout
 */
export async function up(knex: Knex): Promise<void> {
  const sqlite = isSqliteClient(knex);
  const tsDefault = () => nowDefault(knex, sqlite);

  // 1. Idempotent direction backfill on existing ledger rows
  await knex('cashbox_transactions')
    .whereIn('transaction_type', ['TRANSFER_OUT', 'EXPENSE', 'PARTNER_OUT'])
    .andWhere('direction', '<>', 'OUT')
    .update({ direction: 'OUT' });
  await knex('cashbox_transactions')
    .whereIn('transaction_type', ['TRANSFER_IN', 'REVENUE', 'PARTNER_IN'])
    .andWhere('direction', '<>', 'IN')
    .update({ direction: 'IN' });

  await knex('partner_account_transactions')
    .whereIn('transaction_type', ['SENT_TO_PARTNER', 'EXPENSE'])
    .andWhere('direction', '<>', 'OUT')
    .update({ direction: 'OUT' });
  await knex('partner_account_transactions')
    .whereIn('transaction_type', ['RECEIVED_FROM_PARTNER', 'REVENUE'])
    .andWhere('direction', '<>', 'IN')
    .update({ direction: 'IN' });

  // 2. Replace any legacy non-unique reversal indexes and guarantee partial UNIQUE indexes
  await knex.raw('DROP INDEX IF EXISTS idx_cashbox_tx_reversed');
  await knex.raw('DROP INDEX IF EXISTS idx_partner_tx_reversed');
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cashbox_tx_reversed
      ON cashbox_transactions (reversed_transaction_id)
      WHERE reversed_transaction_id IS NOT NULL
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_tx_reversed
      ON partner_account_transactions (reversed_transaction_id)
      WHERE reversed_transaction_id IS NOT NULL
  `);

  // 3. Normalize legacy SQLite 'YYYY-MM-DD HH:MM:SS' timestamps to ISO-8601 UTC
  if (sqlite) {
    for (const entry of LEGACY_TIMESTAMP_COLUMNS) {
      for (const col of entry.columns) {
        await knex.raw(
          `UPDATE "${entry.table}" SET "${col}" = substr("${col}", 1, 10) || 'T' || substr("${col}", 12) || '.000Z' WHERE "${col}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]:[0-9][0-9]'`
        );
      }
    }
  }

  // 4. Add ledger linking columns
  const hasTransferGroup = await knex.schema.hasColumn('cashbox_transactions', 'transfer_group_id');
  if (!hasTransferGroup) {
    await knex.schema.alterTable('cashbox_transactions', (t) => {
      t.string('transfer_group_id', 64).nullable();
      t.index(['transfer_group_id'], 'idx_cashbox_tx_transfer_group');
    });
  }

  const hasLinkedCb = await knex.schema.hasColumn('partner_account_transactions', 'linked_cashbox_transaction_id');
  if (!hasLinkedCb) {
    await knex.schema.alterTable('partner_account_transactions', (t) => {
      t.integer('linked_cashbox_transaction_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('cashbox_transactions')
        .onDelete('RESTRICT');
      t.index(['linked_cashbox_transaction_id'], 'idx_partner_tx_linked_cashbox');
    });
  }

  // 5. Add users.must_change_password
  const hasMustChange = await knex.schema.hasColumn('users', 'must_change_password');
  if (!hasMustChange) {
    if (sqlite) {
      await knex.raw(
        'ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1))'
      );
    } else {
      await knex.schema.alterTable('users', (t) => {
        t.integer('must_change_password').notNullable().defaultTo(0);
        t.check('must_change_password IN (0, 1)', undefined, 'chk_users_must_change_pw');
      });
    }
  }

  // 6. Enforce (transaction_type, direction) consistency & forbid self-reversals
  if (sqlite) {
    await knex.raw(`
      CREATE TRIGGER IF NOT EXISTS trg_cashbox_tx_dir_insert
      BEFORE INSERT ON cashbox_transactions
      BEGIN
        SELECT RAISE(ABORT, 'Invalid cashbox transaction direction')
        WHERE (NEW.transaction_type IN ('TRANSFER_IN', 'REVENUE', 'PARTNER_IN') AND NEW.direction <> 'IN')
           OR (NEW.transaction_type IN ('TRANSFER_OUT', 'EXPENSE', 'PARTNER_OUT') AND NEW.direction <> 'OUT');
        SELECT RAISE(ABORT, 'Transaction cannot reverse itself')
        WHERE NEW.reversed_transaction_id IS NOT NULL AND NEW.reversed_transaction_id = NEW.id;
      END;
    `);
    await knex.raw(`
      CREATE TRIGGER IF NOT EXISTS trg_cashbox_tx_dir_update
      BEFORE UPDATE ON cashbox_transactions
      BEGIN
        SELECT RAISE(ABORT, 'Invalid cashbox transaction direction')
        WHERE (NEW.transaction_type IN ('TRANSFER_IN', 'REVENUE', 'PARTNER_IN') AND NEW.direction <> 'IN')
           OR (NEW.transaction_type IN ('TRANSFER_OUT', 'EXPENSE', 'PARTNER_OUT') AND NEW.direction <> 'OUT');
        SELECT RAISE(ABORT, 'Transaction cannot reverse itself')
        WHERE NEW.reversed_transaction_id IS NOT NULL AND NEW.reversed_transaction_id = NEW.id;
      END;
    `);
    await knex.raw(`
      CREATE TRIGGER IF NOT EXISTS trg_partner_tx_dir_insert
      BEFORE INSERT ON partner_account_transactions
      BEGIN
        SELECT RAISE(ABORT, 'Invalid partner transaction direction')
        WHERE (NEW.transaction_type IN ('RECEIVED_FROM_PARTNER', 'REVENUE') AND NEW.direction <> 'IN')
           OR (NEW.transaction_type IN ('SENT_TO_PARTNER', 'EXPENSE') AND NEW.direction <> 'OUT');
        SELECT RAISE(ABORT, 'Transaction cannot reverse itself')
        WHERE NEW.reversed_transaction_id IS NOT NULL AND NEW.reversed_transaction_id = NEW.id;
      END;
    `);
    await knex.raw(`
      CREATE TRIGGER IF NOT EXISTS trg_partner_tx_dir_update
      BEFORE UPDATE ON partner_account_transactions
      BEGIN
        SELECT RAISE(ABORT, 'Invalid partner transaction direction')
        WHERE (NEW.transaction_type IN ('RECEIVED_FROM_PARTNER', 'REVENUE') AND NEW.direction <> 'IN')
           OR (NEW.transaction_type IN ('SENT_TO_PARTNER', 'EXPENSE') AND NEW.direction <> 'OUT');
        SELECT RAISE(ABORT, 'Transaction cannot reverse itself')
        WHERE NEW.reversed_transaction_id IS NOT NULL AND NEW.reversed_transaction_id = NEW.id;
      END;
    `);
  } else {
    await knex.raw(`
      ALTER TABLE cashbox_transactions
        ADD CONSTRAINT chk_cashbox_tx_type_dir CHECK (
          (transaction_type IN ('TRANSFER_IN', 'REVENUE', 'PARTNER_IN') AND direction = 'IN')
          OR (transaction_type IN ('TRANSFER_OUT', 'EXPENSE', 'PARTNER_OUT') AND direction = 'OUT')
          OR (transaction_type IN ('OPENING_BALANCE', 'ADJUSTMENT', 'REVERSAL'))
        ),
        ADD CONSTRAINT chk_cashbox_tx_no_self_rev CHECK (
          reversed_transaction_id IS NULL OR reversed_transaction_id <> id
        )
    `);
    await knex.raw(`
      ALTER TABLE partner_account_transactions
        ADD CONSTRAINT chk_partner_tx_type_dir CHECK (
          (transaction_type IN ('RECEIVED_FROM_PARTNER', 'REVENUE') AND direction = 'IN')
          OR (transaction_type IN ('SENT_TO_PARTNER', 'EXPENSE') AND direction = 'OUT')
          OR (transaction_type IN ('OPENING_BALANCE', 'ADJUSTMENT', 'REVERSAL'))
        ),
        ADD CONSTRAINT chk_partner_tx_no_self_rev CHECK (
          reversed_transaction_id IS NULL OR reversed_transaction_id <> id
        )
    `);
  }

  // 7. Upgrade idempotency_keys to scoped (tenant_id, user_id, key) with status & expires_at TTL
  const hasIdemTenant = await knex.schema.hasColumn('idempotency_keys', 'tenant_id');
  if (!hasIdemTenant) {
    await knex.schema.dropTableIfExists('idempotency_keys');
    await knex.schema.createTable('idempotency_keys', (t) => {
      t.increments('id').primary();
      t.string('tenant_id', 64).notNullable().defaultTo('');
      t.integer('user_id').notNullable().defaultTo(0);
      t.string('key', 128).notNullable();
      t.string('operation', 100).notNullable();
      t.string('request_hash', 64).notNullable();
      t.string('status', 20).notNullable().defaultTo('COMPLETED').checkIn(['IN_PROGRESS', 'COMPLETED']);
      t.text('response_json').nullable();
      t.timestamp('expires_at').notNullable();
      t.timestamp('created_at').notNullable().defaultTo(tsDefault());
      t.unique(['tenant_id', 'user_id', 'key'], { indexName: 'uq_idempotency_scoped_key' });
      t.index(['expires_at'], 'idx_idempotency_expires_at');
    });
  }

  // 8. Sequential document numbering table
  const hasSequences = await knex.schema.hasTable('document_sequences');
  if (!hasSequences) {
    await knex.schema.createTable('document_sequences', (t) => {
      t.string('prefix', 16).notNullable();
      t.integer('year').notNullable();
      t.integer('last_number').notNullable().defaultTo(0);
      t.timestamp('updated_at').notNullable().defaultTo(tsDefault());
      t.primary(['prefix', 'year']);
      t.check('last_number >= 0', undefined, 'chk_doc_seq_nonneg');
    });
  }

  // 9. DB-persisted login_attempts for brute-force lockout across restarts
  const hasLoginAttempts = await knex.schema.hasTable('login_attempts');
  if (!hasLoginAttempts) {
    await knex.schema.createTable('login_attempts', (t) => {
      t.string('username_key', 120).primary();
      t.integer('failed_attempts').notNullable().defaultTo(0);
      t.timestamp('locked_until').nullable();
      t.timestamp('updated_at').notNullable().defaultTo(tsDefault());
      t.check('failed_attempts >= 0', undefined, 'chk_login_attempts_nonneg');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  const sqlite = isSqliteClient(knex);
  await knex.schema.dropTableIfExists('login_attempts');
  await knex.schema.dropTableIfExists('document_sequences');

  if (sqlite) {
    await knex.raw('DROP TRIGGER IF EXISTS trg_partner_tx_dir_update');
    await knex.raw('DROP TRIGGER IF EXISTS trg_partner_tx_dir_insert');
    await knex.raw('DROP TRIGGER IF EXISTS trg_cashbox_tx_dir_update');
    await knex.raw('DROP TRIGGER IF EXISTS trg_cashbox_tx_dir_insert');
  } else {
    await knex.raw('ALTER TABLE partner_account_transactions DROP CONSTRAINT IF EXISTS chk_partner_tx_no_self_rev');
    await knex.raw('ALTER TABLE partner_account_transactions DROP CONSTRAINT IF EXISTS chk_partner_tx_type_dir');
    await knex.raw('ALTER TABLE cashbox_transactions DROP CONSTRAINT IF EXISTS chk_cashbox_tx_no_self_rev');
    await knex.raw('ALTER TABLE cashbox_transactions DROP CONSTRAINT IF EXISTS chk_cashbox_tx_type_dir');
  }

  const hasMustChange = await knex.schema.hasColumn('users', 'must_change_password');
  if (hasMustChange) {
    await knex.schema.alterTable('users', (t) => {
      t.dropColumn('must_change_password');
    });
  }

  const hasLinkedCb = await knex.schema.hasColumn('partner_account_transactions', 'linked_cashbox_transaction_id');
  if (hasLinkedCb) {
    await knex.schema.alterTable('partner_account_transactions', (t) => {
      t.dropIndex(['linked_cashbox_transaction_id'], 'idx_partner_tx_linked_cashbox');
      t.dropColumn('linked_cashbox_transaction_id');
    });
  }

  const hasTransferGroup = await knex.schema.hasColumn('cashbox_transactions', 'transfer_group_id');
  if (hasTransferGroup) {
    await knex.schema.alterTable('cashbox_transactions', (t) => {
      t.dropIndex(['transfer_group_id'], 'idx_cashbox_tx_transfer_group');
      t.dropColumn('transfer_group_id');
    });
  }
}
