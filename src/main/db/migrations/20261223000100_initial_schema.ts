import type { Knex } from 'knex';

/**
 * Initial schema matching money_transfer_system_sqlite.sql faithfully.
 * Dialect-portable across SQLite and PostgreSQL.
 */
export async function up(knex: Knex): Promise<void> {
  // 1. Auth & RBAC
  await knex.schema.createTable('users', (t) => {
    t.increments('id').primary();
    t.string('username', 120).notNullable().unique();
    t.text('password_hash').notNullable();
    t.string('full_name', 200).notNullable();
    t.string('phone', 50).nullable();
    t.integer('is_active').notNullable().defaultTo(1);
    t.check('is_active IN (0, 1)');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('roles', (t) => {
    t.increments('id').primary();
    t.string('name', 100).notNullable().unique();
    t.text('description').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('permissions', (t) => {
    t.increments('id').primary();
    t.string('code', 100).notNullable().unique();
    t.string('name', 150).notNullable();
    t.text('description').nullable();
  });

  await knex.schema.createTable('user_roles', (t) => {
    t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.integer('role_id').unsigned().notNullable().references('id').inTable('roles').onDelete('CASCADE');
    t.primary(['user_id', 'role_id']);
  });

  await knex.schema.createTable('role_permissions', (t) => {
    t.integer('role_id').unsigned().notNullable().references('id').inTable('roles').onDelete('CASCADE');
    t.integer('permission_id').unsigned().notNullable().references('id').inTable('permissions').onDelete('CASCADE');
    t.primary(['role_id', 'permission_id']);
  });

  // 2. Customers & External Partners
  await knex.schema.createTable('customers', (t) => {
    t.increments('id').primary();
    t.string('full_name', 200).notNullable();
    t.string('phone', 50).nullable();
    t.string('national_id', 100).nullable();
    t.text('address').nullable();
    t.text('notes').nullable();
    t.integer('is_active').notNullable().defaultTo(1);
    t.check('is_active IN (0, 1)');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    t.index(['phone'], 'idx_customers_phone');
    t.index(['national_id'], 'idx_customers_national_id');
  });

  await knex.schema.createTable('external_partners', (t) => {
    t.increments('id').primary();
    t.string('name', 200).notNullable();
    t.string('partner_type', 20).notNullable().checkIn(['AGENT', 'OFFICE']);
    t.string('phone', 50).nullable();
    t.string('country', 100).nullable();
    t.string('city', 100).nullable();
    t.text('address').nullable();
    t.text('notes').nullable();
    t.integer('is_active').notNullable().defaultTo(1);
    t.check('is_active IN (0, 1)');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });

  // 3. Currencies & Exchange Rates
  await knex.schema.createTable('currencies', (t) => {
    t.increments('id').primary();
    t.string('code', 16).notNullable().unique();
    t.string('name', 100).notNullable();
    t.string('symbol', 16).nullable();
    t.integer('decimal_places').notNullable().defaultTo(2);
    t.integer('is_active').notNullable().defaultTo(1);
    t.check('is_active IN (0, 1)');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check('decimal_places >= 0', undefined, 'chk_currencies_decimal_places');
  });

  await knex.schema.createTable('exchange_rates', (t) => {
    t.increments('id').primary();
    t.integer('from_currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.integer('to_currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.decimal('rate', 19, 8).notNullable();
    t.string('rate_type', 40).notNullable().defaultTo('STANDARD');
    t.timestamp('effective_at').notNullable();
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check('rate > 0', undefined, 'chk_exchange_rates_positive');
    t.check('from_currency_id <> to_currency_id', undefined, 'chk_exchange_rates_diff_curr');
    t.index(['from_currency_id', 'to_currency_id', 'effective_at'], 'idx_exchange_rates_pair_time');
  });

  // 4. Partner Accounts & Ledger
  await knex.schema.createTable('partner_accounts', (t) => {
    t.increments('id').primary();
    t.integer('partner_id').unsigned().notNullable().references('id').inTable('external_partners');
    t.integer('currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.decimal('opening_balance', 19, 4).notNullable().defaultTo(0);
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['partner_id', 'currency_id']);
  });

  await knex.schema.createTable('partner_account_transactions', (t) => {
    t.increments('id').primary();
    t.integer('partner_account_id').unsigned().notNullable().references('id').inTable('partner_accounts');
    t.integer('transfer_id').unsigned().nullable();
    t.integer('charge_id').unsigned().nullable();
    t.string('transaction_type', 40)
      .notNullable()
      .checkIn([
        'OPENING_BALANCE',
        'RECEIVED_FROM_PARTNER',
        'SENT_TO_PARTNER',
        'EXPENSE',
        'REVENUE',
        'ADJUSTMENT',
        'REVERSAL'
      ]);
    t.decimal('amount', 19, 4).notNullable();
    t.text('description').nullable();
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check('amount >= 0', undefined, 'chk_partner_tx_amount');
    t.index(['partner_account_id', 'created_at'], 'idx_partner_account_transactions_account');
  });

  // 5. Transfers, Statuses, History, Deliveries
  await knex.schema.createTable('transfer_statuses', (t) => {
    t.increments('id').primary();
    t.string('code', 40).notNullable().unique();
    t.string('name', 100).notNullable();
    t.integer('sort_order').notNullable().defaultTo(0);
  });

  await knex.schema.createTable('transfers', (t) => {
    t.increments('id').primary();
    t.string('transfer_number', 64).notNullable().unique();
    t.string('transfer_type', 20).notNullable().defaultTo('LOCAL').checkIn(['LOCAL', 'EXTERNAL']);
    t.integer('sender_customer_id').unsigned().nullable().references('id').inTable('customers');
    t.integer('sender_partner_id').unsigned().nullable().references('id').inTable('external_partners');
    t.integer('on_behalf_of_customer_id').unsigned().nullable().references('id').inTable('customers');
    t.integer('receiver_customer_id').unsigned().nullable().references('id').inTable('customers');
    t.integer('source_currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.integer('destination_currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.decimal('source_amount', 19, 4).notNullable();
    t.decimal('exchange_rate', 19, 8).notNullable();
    t.decimal('destination_amount', 19, 4).notNullable();
    t.decimal('fee_amount', 19, 4).notNullable().defaultTo(0);
    t.integer('status_id').unsigned().notNullable().references('id').inTable('transfer_statuses');
    t.text('notes').nullable();
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    t.check('source_amount > 0', undefined, 'chk_transfers_source_amount');
    t.check('exchange_rate > 0', undefined, 'chk_transfers_exchange_rate');
    t.check('destination_amount >= 0', undefined, 'chk_transfers_dest_amount');
    t.check('fee_amount >= 0', undefined, 'chk_transfers_fee_amount');
    t.check(
      '(sender_customer_id IS NOT NULL AND sender_partner_id IS NULL) OR (sender_customer_id IS NULL AND sender_partner_id IS NOT NULL)',
      undefined,
      'chk_transfers_sender_xor'
    );
    t.index(['sender_customer_id'], 'idx_transfers_sender_customer');
    t.index(['sender_partner_id'], 'idx_transfers_sender_partner');
    t.index(['receiver_customer_id'], 'idx_transfers_receiver');
    t.index(['status_id'], 'idx_transfers_status');
    t.index(['created_at'], 'idx_transfers_created_at');
  });

  await knex.schema.createTable('transfer_status_history', (t) => {
    t.increments('id').primary();
    t.integer('transfer_id').unsigned().notNullable().references('id').inTable('transfers').onDelete('CASCADE');
    t.integer('status_id').unsigned().notNullable().references('id').inTable('transfer_statuses');
    t.text('notes').nullable();
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['transfer_id', 'created_at'], 'idx_transfer_status_history_transfer');
  });

  await knex.schema.createTable('transfer_deliveries', (t) => {
    t.increments('id').primary();
    t.integer('transfer_id').unsigned().notNullable().unique().references('id').inTable('transfers').onDelete('CASCADE');
    t.integer('delivery_partner_id').unsigned().nullable().references('id').inTable('external_partners');
    t.integer('receiver_customer_id').unsigned().notNullable().references('id').inTable('customers');
    t.decimal('transfer_amount', 19, 4).notNullable();
    t.decimal('delivery_fee', 19, 4).notNullable().defaultTo(0);
    t.integer('delivery_fee_currency_id').unsigned().nullable().references('id').inTable('currencies');
    t.string('fee_paid_by', 20).notNullable().defaultTo('PARTNER').checkIn(['RECEIVER', 'SENDER', 'PARTNER', 'CENTER']);
    t.decimal('amount_delivered', 19, 4).notNullable();
    t.string('verified_name', 200).nullable();
    t.string('verified_phone', 50).nullable();
    t.string('verified_national_id', 100).nullable();
    t.timestamp('delivered_at').nullable();
    t.integer('delivered_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.text('notes').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check('transfer_amount >= 0', undefined, 'chk_td_transfer_amount');
    t.check('delivery_fee >= 0', undefined, 'chk_td_delivery_fee');
    t.check('amount_delivered >= 0', undefined, 'chk_td_amount_delivered');
    t.check('delivery_fee = 0 OR delivery_fee_currency_id IS NOT NULL', undefined, 'chk_td_fee_currency');
    t.index(['delivery_partner_id'], 'idx_transfer_deliveries_partner');
  });

  // 6. Financial Categories, Transfer Charges, Cashboxes & Ledger
  await knex.schema.createTable('financial_categories', (t) => {
    t.increments('id').primary();
    t.string('name', 150).notNullable();
    t.string('category_type', 20).notNullable().checkIn(['EXPENSE', 'REVENUE']);
    t.text('description').nullable();
    t.integer('is_active').notNullable().defaultTo(1);
    t.check('is_active IN (0, 1)');
  });

  await knex.schema.createTable('cashboxes', (t) => {
    t.increments('id').primary();
    t.string('name', 150).notNullable().unique();
    t.integer('currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.decimal('opening_balance', 19, 4).notNullable().defaultTo(0);
    t.integer('is_active').notNullable().defaultTo(1);
    t.check('is_active IN (0, 1)');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('transfer_charges', (t) => {
    t.increments('id').primary();
    t.integer('transfer_id').unsigned().notNullable().references('id').inTable('transfers').onDelete('CASCADE');
    t.integer('partner_id').unsigned().nullable().references('id').inTable('external_partners');
    t.integer('category_id').unsigned().notNullable().references('id').inTable('financial_categories');
    t.string('charge_type', 20).notNullable().checkIn(['EXPENSE', 'REVENUE']);
    t.decimal('amount', 19, 4).notNullable();
    t.integer('currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.text('description').nullable();
    t.integer('cashbox_id').unsigned().nullable().references('id').inTable('cashboxes');
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check('amount >= 0', undefined, 'chk_transfer_charges_amount');
    t.index(['transfer_id'], 'idx_transfer_charges_transfer');
  });

  await knex.schema.createTable('cashbox_transactions', (t) => {
    t.increments('id').primary();
    t.integer('cashbox_id').unsigned().notNullable().references('id').inTable('cashboxes');
    t.integer('transfer_id').unsigned().nullable().references('id').inTable('transfers');
    t.integer('charge_id').unsigned().nullable().references('id').inTable('transfer_charges');
    t.integer('partner_id').unsigned().nullable().references('id').inTable('external_partners');
    t.string('transaction_type', 40)
      .notNullable()
      .checkIn([
        'OPENING_BALANCE',
        'TRANSFER_IN',
        'TRANSFER_OUT',
        'EXPENSE',
        'REVENUE',
        'PARTNER_IN',
        'PARTNER_OUT',
        'ADJUSTMENT',
        'REVERSAL'
      ]);
    t.decimal('amount', 19, 4).notNullable();
    t.text('description').nullable();
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check('amount >= 0', undefined, 'chk_cashbox_tx_amount');
    t.index(['cashbox_id', 'created_at'], 'idx_cashbox_transactions_cashbox');
  });

  // 7. Shipments
  await knex.schema.createTable('shipment_statuses', (t) => {
    t.increments('id').primary();
    t.string('code', 40).notNullable().unique();
    t.string('name', 100).notNullable();
    t.integer('sort_order').notNullable().defaultTo(0);
  });

  await knex.schema.createTable('shipments', (t) => {
    t.increments('id').primary();
    t.string('tracking_number', 64).notNullable().unique();
    t.integer('sender_customer_id').unsigned().nullable().references('id').inTable('customers');
    t.integer('sender_partner_id').unsigned().nullable().references('id').inTable('external_partners');
    t.integer('receiver_customer_id').unsigned().nullable().references('id').inTable('customers');
    t.integer('external_partner_id').unsigned().nullable().references('id').inTable('external_partners');
    t.string('origin', 200).nullable();
    t.string('destination', 200).nullable();
    t.text('description').nullable();
    t.decimal('weight', 12, 3).nullable();
    t.integer('quantity').notNullable().defaultTo(1);
    t.decimal('shipping_fee', 19, 4).notNullable().defaultTo(0);
    t.integer('currency_id').unsigned().nullable().references('id').inTable('currencies');
    t.integer('status_id').unsigned().notNullable().references('id').inTable('shipment_statuses');
    t.integer('transfer_id').unsigned().nullable().references('id').inTable('transfers');
    t.text('notes').nullable();
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    t.check('quantity > 0', undefined, 'chk_shipments_quantity');
    t.check('shipping_fee >= 0', undefined, 'chk_shipments_shipping_fee');
    t.check('sender_customer_id IS NOT NULL OR sender_partner_id IS NOT NULL', undefined, 'chk_shipments_sender');
    t.index(['tracking_number'], 'idx_shipments_tracking');
  });

  await knex.schema.createTable('shipment_status_history', (t) => {
    t.increments('id').primary();
    t.integer('shipment_id').unsigned().notNullable().references('id').inTable('shipments').onDelete('CASCADE');
    t.integer('status_id').unsigned().notNullable().references('id').inTable('shipment_statuses');
    t.string('location', 200).nullable();
    t.text('notes').nullable();
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['shipment_id', 'created_at'], 'idx_shipment_status_history');
  });

  // 8. Invoices
  await knex.schema.createTable('invoices', (t) => {
    t.increments('id').primary();
    t.string('invoice_number', 64).notNullable().unique();
    t.integer('customer_id').unsigned().nullable().references('id').inTable('customers');
    t.integer('transfer_id').unsigned().nullable().references('id').inTable('transfers');
    t.integer('shipment_id').unsigned().nullable().references('id').inTable('shipments');
    t.timestamp('invoice_date').notNullable().defaultTo(knex.fn.now());
    t.decimal('subtotal', 19, 4).notNullable().defaultTo(0);
    t.decimal('discount', 19, 4).notNullable().defaultTo(0);
    t.decimal('total', 19, 4).notNullable().defaultTo(0);
    t.integer('currency_id').unsigned().notNullable().references('id').inTable('currencies');
    t.string('status', 30).notNullable().defaultTo('ISSUED');
    t.integer('created_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check('subtotal >= 0', undefined, 'chk_invoices_subtotal');
    t.check('discount >= 0', undefined, 'chk_invoices_discount');
    t.check('total >= 0', undefined, 'chk_invoices_total');
  });

  await knex.schema.createTable('invoice_items', (t) => {
    t.increments('id').primary();
    t.integer('invoice_id').unsigned().notNullable().references('id').inTable('invoices').onDelete('CASCADE');
    t.text('description').notNullable();
    t.decimal('quantity', 12, 3).notNullable().defaultTo(1);
    t.decimal('unit_price', 19, 4).notNullable().defaultTo(0);
    t.decimal('amount', 19, 4).notNullable().defaultTo(0);
    t.check('quantity > 0', undefined, 'chk_invoice_items_qty');
    t.check('unit_price >= 0', undefined, 'chk_invoice_items_unit_price');
    t.check('amount >= 0', undefined, 'chk_invoice_items_amount');
  });

  // 9. Notifications, Audit Logs & Partner Fee Rules
  await knex.schema.createTable('notifications', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('title', 200).notNullable();
    t.text('message').notNullable();
    t.string('notification_type', 50).nullable();
    t.integer('transfer_id').unsigned().nullable().references('id').inTable('transfers');
    t.integer('shipment_id').unsigned().nullable().references('id').inTable('shipments');
    t.integer('is_read').notNullable().defaultTo(0);
    t.check('is_read IN (0, 1)');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('audit_logs', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.string('table_name', 100).notNullable();
    t.integer('record_id').nullable();
    t.string('action', 60).notNullable();
    t.text('old_values').nullable();
    t.text('new_values').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['table_name', 'record_id'], 'idx_audit_logs_table_record');
  });

  await knex.schema.createTable('partner_fee_rules', (t) => {
    t.increments('id').primary();
    t.integer('partner_id').unsigned().notNullable().references('id').inTable('external_partners');
    t.string('fee_type', 40).notNullable().defaultTo('DELIVERY_COMMISSION').checkIn(['DELIVERY_COMMISSION', 'OTHER']);
    t.string('calculation_type', 20).notNullable().checkIn(['PERCENTAGE', 'FIXED']);
    t.decimal('percentage', 8, 4).nullable();
    t.decimal('fixed_amount', 19, 4).nullable();
    t.integer('currency_id').unsigned().nullable().references('id').inTable('currencies');
    t.decimal('min_amount', 19, 4).nullable();
    t.decimal('max_amount', 19, 4).nullable();
    t.integer('is_active').notNullable().defaultTo(1);
    t.check('is_active IN (0, 1)');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.check(
      "(calculation_type = 'PERCENTAGE' AND percentage IS NOT NULL AND percentage >= 0 AND fixed_amount IS NULL) OR (calculation_type = 'FIXED' AND fixed_amount IS NOT NULL AND fixed_amount >= 0 AND percentage IS NULL)",
      undefined,
      'chk_partner_fee_rules_calc'
    );
  });
}

export async function down(knex: Knex): Promise<void> {
  const tables = [
    'partner_fee_rules',
    'audit_logs',
    'notifications',
    'invoice_items',
    'invoices',
    'shipment_status_history',
    'shipments',
    'shipment_statuses',
    'cashbox_transactions',
    'transfer_charges',
    'cashboxes',
    'financial_categories',
    'transfer_deliveries',
    'transfer_status_history',
    'transfers',
    'transfer_statuses',
    'partner_account_transactions',
    'partner_accounts',
    'exchange_rates',
    'currencies',
    'external_partners',
    'customers',
    'role_permissions',
    'user_roles',
    'permissions',
    'roles',
    'users'
  ];
  for (const table of tables) {
    await knex.schema.dropTableIfExists(table);
  }
}
