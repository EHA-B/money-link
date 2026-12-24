import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBackendContainer } from '../src/main/container';
import { initDatabase } from '../src/main/db/dbManager';
import { createSqliteKnex } from '../src/main/db/knex';
import type { ISyncTransport } from '../src/main/services/sync/syncTransport';
import { setupTestContext } from './helpers';

describe('Dual-mode sync outbox and hardened SQLite backup/restore', () => {
  it('blocks sync in OFFLINE mode and pushes/records conflicts in ONLINE_SYNC mode', async () => {
    const ctx = await setupTestContext();
    try {
      const { syncEngine, customer } = ctx.container.services;

      // Default edition is OFFLINE
      const initialStatus = await syncEngine.getStatus();
      expect(initialStatus.edition).toBe('OFFLINE');
      expect(initialStatus.outboxEnabled).toBe(false);

      await expect(syncEngine.pushPending()).rejects.toMatchObject({ code: 'SYNC_DISABLED' });

      // Enable ONLINE_SYNC edition
      await syncEngine.setEdition({
        edition: 'ONLINE_SYNC',
        syncApiUrl: 'https://sync.example.com',
        tenantId: 'tenant-demo-1'
      });

      // Creating customers now enqueues transactional outbox rows
      await customer.createCustomer({ fullName: 'Sync Customer 1' });
      await customer.createCustomer({ fullName: 'Sync Customer 2' });

      const beforePush = await syncEngine.getStatus();
      expect(beforePush.pendingCount).toBe(2);

      // Mock transport: first item SYNCED, second item CONFLICT
      const mockTransport: ISyncTransport = {
        pushBatch: async (items) => [
          { outboxUuid: items[0]!.uuid, status: 'SYNCED' },
          {
            outboxUuid: items[1]!.uuid,
            status: 'CONFLICT',
            serverPayload: { fullName: 'Server Version' },
            error: 'Version mismatch'
          }
        ],
        pullDelta: async () => ({
          records: [],
          nextCursor: 'cursor-100',
          hasMore: false
        })
      };

      syncEngine.setTransportForTesting(mockTransport);
      const pushRes = await syncEngine.pushPending();
      expect(pushRes).toEqual({ attempted: 2, synced: 1, conflicts: 1, failed: 0 });

      const conflicts = await syncEngine.listConflicts(true);
      expect(conflicts).toHaveLength(1);

      const resolved = await syncEngine.resolveConflict({
        conflictId: conflicts[0]!.id,
        resolution: 'RESOLVED_SERVER'
      });
      expect(resolved.resolutionStatus).toBe('RESOLVED_SERVER');

      const pullRes = await syncEngine.pullUpdates();
      expect(pullRes.nextCursor).toBe('cursor-100');
      expect((await syncEngine.getStatus()).lastPulledCursor).toBe('cursor-100');
    } finally {
      await ctx.cleanup();
    }
  });

  it('creates atomic verified backup with SHA-256, verifies read-only, rejects UNC/active DB, and restores safely', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'money-link-backup-'));
    const liveDbFile = path.join(tmpDir, 'live.db');
    const backupFile = path.join(tmpDir, 'test-backup.db');
    const backupDir = path.join(tmpDir, 'backups');

    let db = createSqliteKnex(liveDbFile);
    await initDatabase(db, {
      dbFilePath: liveDbFile,
      backupDir,
      seedOptions: { initialAdminUsername: 'admin', initialAdminPassword: 'TestPassword!123' }
    });
    let container = createBackendContainer(db, { dbFilePath: liveDbFile, backupDir });
    await container.services.auth.login({ username: 'admin', password: 'TestPassword!123' });

    try {
      await container.services.customer.createCustomer({ fullName: 'Backup Customer Original' });

      // Reject UNC/network path
      await expect(
        container.services.backup.createBackup({ targetPath: '\\\\evil-host\\share\\dump.db' })
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      // Reject targeting active DB file
      await expect(
        container.services.backup.createBackup({ targetPath: liveDbFile })
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      const created = await container.services.backup.createBackup({ targetPath: backupFile });
      expect(created.integrityCheck).toBe('ok');
      expect(created.sizeBytes).toBeGreaterThan(0);
      expect(created.sha256).toMatch(/^[a-f0-9]{64}$/);

      // Verify read-only leaves NO -wal/-shm sidecar on backup file
      const verified = await container.services.backup.verifyBackup({ backupPath: backupFile });
      expect(verified.valid).toBe(true);
      expect(verified.missingTables).toEqual([]);
      expect(verified.foreignKeyViolations).toBe(0);
      expect(verified.sha256).toBe(created.sha256);
      expect(fs.existsSync(`${backupFile}-wal`)).toBe(false);

      // Mutate live DB, then restore from backup and verify original state returns
      await container.services.customer.createCustomer({ fullName: 'Customer After Backup' });
      const beforeRestore = await container.services.customer.searchCustomers({});
      expect(beforeRestore.total).toBe(2);

      const restoreResult = await container.services.backup.restoreBackup(
        { backupPath: backupFile },
        {
          closeCurrentDb: async () => {
            await db.destroy();
          },
          reopenDb: async (file) => {
            db = createSqliteKnex(file);
            container = createBackendContainer(db, { dbFilePath: liveDbFile, backupDir });
            await container.services.auth.login({ username: 'admin', password: 'TestPassword!123' });
          }
        }
      );
      expect(restoreResult.sha256).toBe(created.sha256);
      expect(fs.existsSync(restoreResult.safetyBackupPath)).toBe(true);

      const afterRestore = await container.services.customer.searchCustomers({});
      expect(afterRestore.total).toBe(1);
      expect(afterRestore.rows[0]?.fullName).toBe('Backup Customer Original');
    } finally {
      await db.destroy();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
