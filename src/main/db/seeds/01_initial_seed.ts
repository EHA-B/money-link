import type { Knex } from 'knex';
import { hashPassword } from '../../auth/password';
import { generateUuid } from '../../utils/uuid';

const TRANSFER_STATUSES = [
  { code: 'PENDING', name: 'Pending', sort_order: 1 },
  { code: 'PROCESSING', name: 'Processing', sort_order: 2 },
  { code: 'READY', name: 'Ready for Delivery', sort_order: 3 },
  { code: 'DELIVERED', name: 'Delivered', sort_order: 4 },
  { code: 'CANCELLED', name: 'Cancelled', sort_order: 5 },
  { code: 'RETURNED', name: 'Returned', sort_order: 6 }
];

const SHIPMENT_STATUSES = [
  { code: 'REGISTERED', name: 'Registered', sort_order: 1 },
  { code: 'RECEIVED', name: 'Received', sort_order: 2 },
  { code: 'IN_TRANSIT', name: 'In Transit', sort_order: 3 },
  { code: 'ARRIVED', name: 'Arrived', sort_order: 4 },
  { code: 'READY_FOR_DELIVERY', name: 'Ready for Delivery', sort_order: 5 },
  { code: 'DELIVERED', name: 'Delivered', sort_order: 6 },
  { code: 'CANCELLED', name: 'Cancelled', sort_order: 7 },
  { code: 'RETURNED', name: 'Returned', sort_order: 8 },
  { code: 'LOST', name: 'Lost', sort_order: 9 }
];

const PERMISSIONS = [
  // Original 15 permissions from money_transfer_system_sqlite.sql
  { code: 'TRANSFER_CREATE', name: 'Create Transfer', description: 'Create new money transfers' },
  { code: 'TRANSFER_EDIT', name: 'Edit Transfer', description: 'Update transfer status or add charges' },
  { code: 'TRANSFER_CANCEL', name: 'Cancel Transfer', description: 'Cancel transfers with compensating reversals' },
  { code: 'TRANSFER_DELIVER', name: 'Deliver Transfer', description: 'Deliver transfers to receivers' },
  { code: 'CUSTOMER_CREATE', name: 'Create Customer', description: 'Create new customer records' },
  { code: 'CUSTOMER_EDIT', name: 'Edit Customer', description: 'Edit or deactivate customer records' },
  { code: 'PARTNER_VIEW', name: 'View Partners', description: 'View external agents and offices' },
  { code: 'PARTNER_BALANCE_VIEW', name: 'View Partner Balances', description: 'View partner balances and statements' },
  { code: 'CASHBOX_VIEW', name: 'View Cashboxes', description: 'View cashboxes and ledger statements' },
  { code: 'CASHBOX_TRANSACTION_CREATE', name: 'Create Cashbox Transaction', description: 'Record cashbox movements and transfers' },
  { code: 'EXPENSE_CREATE', name: 'Create Expense', description: 'Record expense transactions' },
  { code: 'REVENUE_CREATE', name: 'Create Revenue', description: 'Record revenue transactions' },
  { code: 'REPORT_VIEW', name: 'View Reports', description: 'View reports and reconciliation' },
  { code: 'USER_MANAGE', name: 'Manage Users', description: 'Manage users and role assignments' },
  { code: 'SETTINGS_MANAGE', name: 'Manage Settings', description: 'Manage currencies, categories, and settings' },
  // Additional operational permissions for full backend coverage
  { code: 'PARTNER_MANAGE', name: 'Manage Partners', description: 'Create/edit partners, accounts, settlements, and fee rules' },
  { code: 'SHIPMENT_MANAGE', name: 'Manage Shipments', description: 'Create and update shipments' },
  { code: 'INVOICE_MANAGE', name: 'Manage Invoices', description: 'Create and cancel invoices' },
  { code: 'EXCHANGE_RATE_MANAGE', name: 'Manage Exchange Rates', description: 'Record exchange rate history' },
  { code: 'SYNC_MANAGE', name: 'Manage Sync', description: 'Configure and run PostgreSQL sync' },
  { code: 'BACKUP_MANAGE', name: 'Manage Backups', description: 'Create and verify database backups' },
  { code: 'AUDIT_VIEW', name: 'View Audit Logs', description: 'Inspect immutable audit logs' }
];

const CASHIER_PERMISSION_CODES = [
  'TRANSFER_CREATE',
  'TRANSFER_EDIT',
  'TRANSFER_DELIVER',
  'CUSTOMER_CREATE',
  'CUSTOMER_EDIT',
  'PARTNER_VIEW',
  'CASHBOX_VIEW',
  'CASHBOX_TRANSACTION_CREATE',
  'EXPENSE_CREATE',
  'REVENUE_CREATE',
  'SHIPMENT_MANAGE',
  'INVOICE_MANAGE',
  'REPORT_VIEW'
];

const VIEWER_PERMISSION_CODES = [
  'PARTNER_VIEW',
  'PARTNER_BALANCE_VIEW',
  'CASHBOX_VIEW',
  'REPORT_VIEW'
];

const DEFAULT_CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$', decimal_places: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', decimal_places: 2 },
  { code: 'YER', name: 'Yemeni Rial', symbol: 'YER', decimal_places: 2 },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', decimal_places: 2 }
];

export interface SeedOptions {
  initialAdminUsername?: string;
  initialAdminPassword?: string;
  deviceId?: string;
}

/**
 * Idempotent initial seed safe to run on every app boot.
 * Never overwrites existing user data or resets balances.
 */
export async function runInitialSeed(knex: Knex, options: SeedOptions = {}): Promise<void> {
  // 1. Transfer statuses
  for (const s of TRANSFER_STATUSES) {
    await knex('transfer_statuses').insert(s).onConflict('code').ignore();
  }

  // 2. Shipment statuses
  for (const s of SHIPMENT_STATUSES) {
    await knex('shipment_statuses').insert(s).onConflict('code').ignore();
  }

  // 3. Permissions
  for (const p of PERMISSIONS) {
    await knex('permissions').insert(p).onConflict('code').ignore();
  }

  // 4. Default roles
  const roleDefs = [
    { name: 'ADMIN', description: 'Full system administrator' },
    { name: 'CASHIER', description: 'Front-desk transfer and cashbox operator' },
    { name: 'VIEWER', description: 'Read-only reporting access' }
  ];
  for (const r of roleDefs) {
    await knex('roles').insert(r).onConflict('name').ignore();
  }

  const roles = await knex<{ id: number; name: string }>('roles').select('id', 'name');
  const perms = await knex<{ id: number; code: string }>('permissions').select('id', 'code');
  const roleByName = new Map(roles.map((r) => [r.name, r.id]));
  const permByCode = new Map(perms.map((p) => [p.code, p.id]));

  const linkRolePerms = async (roleName: string, codes: string[]): Promise<void> => {
    const roleId = roleByName.get(roleName);
    if (!roleId) return;
    for (const code of codes) {
      const permId = permByCode.get(code);
      if (!permId) continue;
      await knex('role_permissions')
        .insert({ role_id: roleId, permission_id: permId })
        .onConflict(['role_id', 'permission_id'])
        .ignore();
    }
  };

  await linkRolePerms('ADMIN', PERMISSIONS.map((p) => p.code));
  await linkRolePerms('CASHIER', CASHIER_PERMISSION_CODES);
  await linkRolePerms('VIEWER', VIEWER_PERMISSION_CODES);

  // 5. Default app_settings
  const deviceId = options.deviceId ?? generateUuid();
  const defaultSettings = [
    { key: 'edition', value: 'OFFLINE', description: 'App edition: OFFLINE (local SQLite) or ONLINE_SYNC (PostgreSQL sync)' },
    { key: 'device_id', value: deviceId, description: 'Unique identifier for this installation' },
    { key: 'sync_outbox_enabled', value: 'false', description: 'Record mutations in sync_outbox when true' },
    { key: 'sync_api_url', value: '', description: 'Remote PostgreSQL Sync API base URL' },
    { key: 'tenant_id', value: '', description: 'Remote tenant UUID for online sync edition' }
  ];
  for (const setting of defaultSettings) {
    await knex('app_settings').insert(setting).onConflict('key').ignore();
  }

  // 6. Default sync_state stream
  await knex('sync_state')
    .insert({
      stream_name: 'default',
      last_pulled_cursor: null,
      last_status: 'IDLE'
    })
    .onConflict('stream_name')
    .ignore();

  // 7. Default currencies (only if currencies table is empty)
  const currencyCountRow = await knex('currencies').count<{ cnt: string | number }>('* as cnt').first();
  if (Number(currencyCountRow?.cnt ?? 0) === 0) {
    for (const c of DEFAULT_CURRENCIES) {
      await knex('currencies').insert({
        ...c,
        uuid: generateUuid(),
        device_id: deviceId,
        is_active: 1,
        sync_version: 1
      });
    }
  }

  // 8. Default admin user (only when users table is empty)
  const userCountRow = await knex('users').count<{ cnt: string | number }>('* as cnt').first();
  if (Number(userCountRow?.cnt ?? 0) === 0) {
    const adminUsername = options.initialAdminUsername ?? process.env.MONEY_LINK_INITIAL_ADMIN_USERNAME ?? 'admin';
    // Documented dev default only when no env password is supplied; never logged.
    const adminPassword = options.initialAdminPassword ?? process.env.MONEY_LINK_INITIAL_ADMIN_PASSWORD ?? 'Admin@12345!';
    const passwordHash = await hashPassword(adminPassword);

    const inserted = await knex('users')
      .insert({
        uuid: generateUuid(),
        device_id: deviceId,
        username: adminUsername,
        password_hash: passwordHash,
        full_name: 'System Administrator',
        is_active: 1,
        sync_version: 1
      })
      .returning('id');

    let adminUserId: number;
    const first = inserted[0];
    if (typeof first === 'number') {
      adminUserId = first;
    } else if (typeof first === 'object' && first !== null && 'id' in first) {
      adminUserId = Number((first as { id: number | string }).id);
    } else {
      const row = await knex('users').where({ username: adminUsername }).first<{ id: number }>();
      if (!row) throw new Error('Failed to create initial admin user');
      adminUserId = row.id;
    }

    const adminRoleId = roleByName.get('ADMIN');
    if (adminRoleId) {
      await knex('user_roles')
        .insert({ user_id: adminUserId, role_id: adminRoleId })
        .onConflict(['user_id', 'role_id'])
        .ignore();
    }
  }
}
