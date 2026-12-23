import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/main/auth/password';
import { setupTestContext } from './helpers';

describe('Authentication, RBAC, rate limiting, and secret hygiene', () => {
  it('hashes and verifies passwords with crypto.scrypt + unique salt', async () => {
    const h1 = await hashPassword('MySecretPass!99');
    const h2 = await hashPassword('MySecretPass!99');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('MySecretPass!99', h1)).toBe(true);
    expect(await verifyPassword('WrongPass', h1)).toBe(false);
  });

  it('never exposes password_hash in DTOs or audit logs and enforces RBAC', async () => {
    const ctx = await setupTestContext();
    try {
      const roles = await ctx.container.services.auth.listRoles();
      const viewerRole = roles.find((r) => r.name === 'VIEWER');
      expect(viewerRole).toBeDefined();

      const viewer = await ctx.container.services.auth.createUser({
        username: 'viewer1',
        password: 'ViewerPassword!1',
        fullName: 'Viewer User',
        roleIds: [viewerRole!.id]
      });

      expect('password_hash' in (viewer as unknown as Record<string, unknown>)).toBe(false);
      expect('passwordHash' in (viewer as unknown as Record<string, unknown>)).toBe(false);

      const audits = await ctx.container.services.systemQuery.listAuditLogs({ tableName: 'users' });
      const rawAuditStr = JSON.stringify(audits.rows);
      expect(rawAuditStr).not.toContain('password_hash');
      expect(rawAuditStr).not.toContain('ViewerPassword!1');

      // Log in as viewer -> creating a customer must fail with UNAUTHORIZED
      await ctx.container.services.auth.logout();
      await ctx.container.services.auth.login({ username: 'viewer1', password: 'ViewerPassword!1' });

      await expect(
        ctx.container.services.customer.createCustomer({ fullName: 'Blocked Customer' })
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    } finally {
      await ctx.cleanup();
    }
  });

  it('locks login after repeated failed attempts', async () => {
    const ctx = await setupTestContext();
    try {
      await ctx.container.services.auth.logout();
      for (let i = 0; i < 5; i += 1) {
        await expect(
          ctx.container.services.auth.login({ username: 'admin', password: 'bad-password' })
        ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
      }
      await expect(
        ctx.container.services.auth.login({ username: 'admin', password: 'TestPassword!123' })
      ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });
    } finally {
      await ctx.cleanup();
    }
  });
});
