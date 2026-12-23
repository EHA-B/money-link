import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ISyncTransport } from '../src/main/services/sync/syncTransport';
import { setupTestContext } from './helpers';

describe('Dual-mode sync outbox and SQLite backup verification', () => {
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

  it('creates and verifies a consistent SQLite backup with VACUUM INTO', async () => {
    const ctx = await setupTestContext();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'money-link-backup-'));
    const backupFile = path.join(tmpDir, 'test-backup.db');
    try {
      await ctx.container.services.customer.createCustomer({ fullName: 'Backup Customer' });
      const created = await ctx.container.services.backup.createBackup({ targetPath: backupFile });
      expect(created.integrityCheck).toBe('ok');
      expect(created.sizeBytes).toBeGreaterThan(0);

      const verified = await ctx.container.services.backup.verifyBackup({ backupPath: backupFile });
      expect(verified.valid).toBe(true);
      expect(verified.missingTables).toEqual([]);
      expect(verified.foreignKeyViolations).toBe(0);
    } finally {
      await ctx.cleanup();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
