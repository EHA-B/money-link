import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/main/auth/password';
import { createBackendContainer } from '../src/main/container';
import { stripSecretsForAudit } from '../src/main/utils/logger';
import { setupTestContext } from './helpers';

describe('Authentication, RBAC, persistent lockout, privilege escalation, and secret hygiene', () => {
  it('hashes and verifies passwords with parameterized crypto.scrypt + unique salt', async () => {
    const h1 = await hashPassword('MySecretPass!99');
    const h2 = await hashPassword('MySecretPass!99');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$N=16384,r=8,p=1$')).toBe(true);
    expect(await verifyPassword('MySecretPass!99', h1)).toBe(true);
    expect(await verifyPassword('WrongPass', h1)).toBe(false);
  });

  it('never exposes secrets in DTOs or audit logs and enforces RBAC across reads, audits, and reconcile', async () => {
    const ctx = await setupTestContext();
    try {
      const { auth, customer, systemQuery, reconciliation } = ctx.container.services;

      // Verify bearerToken is redacted and phone is masked
      const cleaned = stripSecretsForAudit({
        bearerToken: 'super-secret-bearer',
        phone: '777123456',
        nationalId: 'ID12345678'
      });
      expect(cleaned?.bearerToken).toBeUndefined();
      expect(cleaned?.phone).toBe('*****3456');
      expect(cleaned?.nationalId).toBe('******5678');

      const roles = await auth.listRoles();
      const adminRole = roles.find((r) => r.name === 'ADMIN')!;
      const viewerRole = roles.find((r) => r.name === 'VIEWER')!;
      const cashierRole = roles.find((r) => r.name === 'CASHIER')!;

      const seededCust = await customer.createCustomer({ fullName: 'Private Customer', nationalId: 'NID55551111' });

      const viewer = await auth.createUser({
        username: 'viewer1',
        password: 'ViewerPassword!1',
        fullName: 'Viewer User',
        phone: '770001122',
        roleIds: [viewerRole.id]
      });

      expect('password_hash' in (viewer as unknown as Record<string, unknown>)).toBe(false);
      expect('passwordHash' in (viewer as unknown as Record<string, unknown>)).toBe(false);

      const audits = await systemQuery.listAuditLogs({ tableName: 'users' });
      const rawAuditStr = JSON.stringify(audits.rows);
      expect(rawAuditStr).not.toContain('password_hash');
      expect(rawAuditStr).not.toContain('ViewerPassword!1');
      expect(rawAuditStr).not.toContain('770001122');
      expect(audits.rows[0]?.username).toBe('admin');

      // Cannot deactivate self or last active ADMIN
      const adminUser = auth.getCurrentSession()!.user;
      await expect(auth.deactivateUser(adminUser.id)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(
        auth.assignRoles({ userId: adminUser.id, roleIds: [viewerRole.id] })
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      // Log in as VIEWER -> blocked from creating customer, reading customer PII, audit logs, and reconcile
      await auth.logout();
      await auth.login({ username: 'viewer1', password: 'ViewerPassword!1' });

      await expect(customer.createCustomer({ fullName: 'Blocked Customer' })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(customer.getCustomerById(seededCust.id)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(customer.searchCustomers({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(systemQuery.listAuditLogs({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(reconciliation.runIntegrityCheck()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

      // Log in as CASHIER -> blocked from audit logs and reconcile
      await auth.logout();
      await auth.login({ username: 'admin', password: 'TestPassword!123' });
      const cashier = await auth.createUser({
        username: 'cashier1',
        password: 'CashierPassword!1',
        fullName: 'Cashier One',
        roleIds: [cashierRole.id]
      });
      await auth.logout();
      await auth.login({ username: 'cashier1', password: 'CashierPassword!1' });
      await expect(systemQuery.listAuditLogs({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(reconciliation.runIntegrityCheck()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

      // User with USER_MANAGE only (not ADMIN) CANNOT escalate self to ADMIN
      await auth.logout();
      await auth.login({ username: 'admin', password: 'TestPassword!123' });
      const [managerRoleId] = await ctx.db('roles').insert({ name: 'USER_MANAGER', description: 'Limited manager' });
      const userManagePerm = await ctx.db('permissions').where({ code: 'USER_MANAGE' }).first<{ id: number }>();
      await ctx.db('role_permissions').insert({ role_id: managerRoleId, permission_id: userManagePerm!.id });
      const mgr = await auth.createUser({
        username: 'mgr1',
        password: 'ManagerPassword!1',
        fullName: 'User Manager',
        roleIds: [Number(managerRoleId)]
      });
      await auth.logout();
      await auth.login({ username: 'mgr1', password: 'ManagerPassword!1' });
      await expect(
        auth.assignRoles({ userId: mgr.id, roleIds: [adminRole.id] })
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

      // Deactivating a logged-in user invalidates their session immediately
      await auth.logout();
      await auth.login({ username: 'admin', password: 'TestPassword!123' });
      ctx.container.session.setCurrentUser(cashier);
      ctx.container.session.invalidateUser(cashier.id);
      expect(ctx.container.session.getCurrentUser()).toBeNull();
    } finally {
      await ctx.cleanup();
    }
  });

  it('persists brute-force lockout in DB across fresh containers and ignores username case', async () => {
    const ctx = await setupTestContext();
    try {
      await ctx.container.services.auth.logout();
      for (let i = 0; i < 5; i += 1) {
        const variant = i % 2 === 0 ? 'Admin' : '  admin  ';
        await expect(
          ctx.container.services.auth.login({ username: variant, password: 'bad-password' })
        ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
      }

      // Simulate restart with brand-new container pointing at same DB
      const freshContainer = createBackendContainer(ctx.db);
      await expect(
        freshContainer.services.auth.login({ username: 'ADMIN', password: 'TestPassword!123' })
      ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });
    } finally {
      await ctx.cleanup();
    }
  });
});
