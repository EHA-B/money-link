import type { Knex } from 'knex';

const SYNC_METADATA_TABLES = [
  'users',
  'customers',
  'external_partners',
  'currencies',
  'exchange_rates',
  'partner_accounts',
  'partner_account_transactions',
  'transfers',
  'transfer_deliveries',
  'financial_categories',
  'transfer_charges',
  'cashboxes',
  'cashbox_transactions',
  'shipments',
  'invoices',
  'partner_fee_rules'
];

const SOFT_DELETE_TABLES = [
  'customers',
  'external_partners',
  'currencies',
  'financial_categories',
  'cashboxes',
  'partner_fee_rules'
];

/**
 * Adds PostgreSQL sync metadata columns, explicit ledger direction & reversal links,
 * idempotency keys, app settings, transactional outbox, sync state, and conflict tracking.
 */
export async function up(knex: Knex): Promise<void> {
  // 1. Add sync metadata columns to domain tables (non-destructive, nullable for smooth upgrades)
  for (const tableName of SYNC_METADATA_TABLES) {
    const hasUuid = await knex.schema.hasColumn(tableName, 'uuid');
    if (!hasUuid) {
      await knex.schema.alterTable(tableName, (t) => {
        t.string('uuid', 64).nullable().unique();
        t.string('tenant_id', 64).nullable();
        t.string('device_id', 64).nullable();
        t.integer('sync_version').notNullable().defaultTo(1);
        t.timestamp('synced_at').nullable();
      });
    }
  }

  for (const tableName of SOFT_DELETE_TABLES) {
    const hasDeletedAt = await knex.schema.hasColumn(tableName, 'deleted_at');
    if (!hasDeletedAt) {
      await knex.schema.alterTable(tableName, (t) => {
        t.timestamp('deleted_at').nullable();
      });
    }
  }

  // 2. Harden append-only ledger tables with explicit direction & reversal linkage
  await knex.schema.alterTable('cashbox_transactions', (t) => {
    t.string('direction', 8).notNullable().defaultTo('IN').checkIn(['IN', 'OUT']);
    t.integer('reversed_transaction_id').unsigned().nullable().references('id').inTable('cashbox_transactions');
    t.text('reversal_reason').nullable();
    t.index(['reversed_transaction_id'], 'idx_cashbox_tx_reversed');
    t.index(['transfer_id'], 'idx_cashbox_tx_transfer');
  });

  await knex.schema.alterTable('partner_account_transactions', (t) => {
    t.string('direction', 8).notNullable().defaultTo('IN').checkIn(['IN', 'OUT']);
    t.integer('reversed_transaction_id').unsigned().nullable().references('id').inTable('partner_account_transactions');
    t.text('reversal_reason').nullable();
    t.index(['reversed_transaction_id'], 'idx_partner_tx_reversed');
    t.index(['transfer_id'], 'idx_partner_tx_transfer');
  });

  // 3. Idempotency keys (Rule 31)
  await knex.schema.createTable('idempotency_keys', (t) => {
    t.increments('id').primary();
    t.string('key', 128).notNullable().unique();
    t.string('operation', 100).notNullable();
    t.string('request_hash', 64).notNullable();
    t.text('response_json').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });

  // 4. App settings (edition mode, device_id, tenant_id, sync & backup config)
  await knex.schema.createTable('app_settings', (t) => {
    t.string('key', 100).primary();
    t.text('value').notNullable();
    t.text('description').nullable();
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });

  // 5. Transactional Outbox for SQLite <-> PostgreSQL sync
  await knex.schema.createTable('sync_outbox', (t) => {
    t.increments('id').primary();
    t.string('uuid', 64).notNullable().unique();
    t.string('entity_table', 100).notNullable();
    t.string('entity_uuid', 64).notNullable();
    t.string('operation', 40).notNullable();
    t.text('payload_json').notNullable();
    t.string('idempotency_key', 128).notNullable().unique();
    t.string('status', 20)
      .notNullable()
      .defaultTo('PENDING')
      .checkIn(['PENDING', 'IN_FLIGHT', 'SYNCED', 'CONFLICT', 'FAILED']);
    t.integer('retry_count').notNullable().defaultTo(0);
    t.text('last_error').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('synced_at').nullable();
    t.index(['status', 'created_at'], 'idx_sync_outbox_status_created');
    t.index(['entity_table', 'entity_uuid'], 'idx_sync_outbox_entity');
  });

  // 6. Sync cursor state per stream
  await knex.schema.createTable('sync_state', (t) => {
    t.string('stream_name', 100).primary();
    t.string('last_pulled_cursor', 255).nullable();
    t.timestamp('last_pushed_at').nullable();
    t.timestamp('last_pulled_at').nullable();
    t.string('last_status', 40).nullable();
    t.text('last_error').nullable();
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });

  // 7. Sync conflicts awaiting review/resolution
  await knex.schema.createTable('sync_conflicts', (t) => {
    t.increments('id').primary();
    t.integer('outbox_id').unsigned().nullable().references('id').inTable('sync_outbox').onDelete('SET NULL');
    t.string('entity_table', 100).notNullable();
    t.string('entity_uuid', 64).notNullable();
    t.text('local_payload').notNullable();
    t.text('server_payload').notNullable();
    t.string('resolution_status', 24)
      .notNullable()
      .defaultTo('OPEN')
      .checkIn(['OPEN', 'RESOLVED_LOCAL', 'RESOLVED_SERVER', 'DISMISSED']);
    t.integer('resolved_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('resolved_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['resolution_status'], 'idx_sync_conflicts_status');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('sync_conflicts');
  await knex.schema.dropTableIfExists('sync_state');
  await knex.schema.dropTableIfExists('sync_outbox');
  await knex.schema.dropTableIfExists('app_settings');
  await knex.schema.dropTableIfExists('idempotency_keys');

  await knex.schema.alterTable('partner_account_transactions', (t) => {
    t.dropIndex(['transfer_id'], 'idx_partner_tx_transfer');
    t.dropIndex(['reversed_transaction_id'], 'idx_partner_tx_reversed');
    t.dropColumn('reversal_reason');
    t.dropColumn('reversed_transaction_id');
    t.dropColumn('direction');
  });

  await knex.schema.alterTable('cashbox_transactions', (t) => {
    t.dropIndex(['transfer_id'], 'idx_cashbox_tx_transfer');
    t.dropIndex(['reversed_transaction_id'], 'idx_cashbox_tx_reversed');
    t.dropColumn('reversal_reason');
    t.dropColumn('reversed_transaction_id');
    t.dropColumn('direction');
  });

  for (const tableName of SOFT_DELETE_TABLES) {
    await knex.schema.alterTable(tableName, (t) => {
      t.dropColumn('deleted_at');
    });
  }

  for (const tableName of SYNC_METADATA_TABLES) {
    await knex.schema.alterTable(tableName, (t) => {
      t.dropColumn('synced_at');
      t.dropColumn('sync_version');
      t.dropColumn('device_id');
      t.dropColumn('tenant_id');
      t.dropColumn('uuid');
    });
  }
}
