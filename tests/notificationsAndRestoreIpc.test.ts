import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { describe, expect, it } from 'vitest';
import { createBackendContainer, type BackendContainer } from '../src/main/container';
import { initDatabase } from '../src/main/db/dbManager';
import { createSqliteKnex } from '../src/main/db/knex';
import { registerAllIpcHandlers } from '../src/main/ipc';
import { IPC_CHANNELS } from '../src/shared/ipc-channels';
import type { IpcResponse } from '../src/shared/types/envelope';
import { setupTestContext } from './helpers';

describe('Workflow notifications and dynamic restore IPC reload', () => {
  it('automatically emits notifications on transfer READY/DELIVERED/CANCELLED/RETURNED and shipment ARRIVED/READY_FOR_DELIVERY', async () => {
    const ctx = await setupTestContext();
    try {
      const { services } = ctx.container;
      const cb = await services.cashbox.createCashbox({
        name: 'Main USD',
        currencyId: ctx.usdId,
        openingBalance: '5000'
      });
      const sender = await services.customer.createCustomer({ fullName: 'Sender One' });
      const receiver = await services.customer.createCustomer({ fullName: 'Receiver One' });

      // Transfer 1: PENDING -> READY -> DELIVERED -> RETURNED
      const t1 = await services.transfer.createTransfer({
        transferType: 'LOCAL',
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '200',
        cashboxId: cb.id
      });
      await services.transfer.transitionStatus({
        transferId: t1.transfer.id,
        targetStatusCode: 'READY'
      });
      await services.delivery.deliverTransfer({
        transferId: t1.transfer.id,
        receiverCustomerId: receiver.id,
        cashboxId: cb.id,
        feePaidBy: 'RECEIVER'
      });
      await services.transfer.transitionStatus({
        transferId: t1.transfer.id,
        targetStatusCode: 'RETURNED',
        reason: 'Customer requested return'
      });

      // Transfer 2: PENDING -> CANCELLED
      const t2 = await services.transfer.createTransfer({
        transferType: 'LOCAL',
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '100',
        cashboxId: cb.id
      });
      await services.transfer.cancelTransfer({
        transferId: t2.transfer.id,
        reason: 'Duplicate order'
      });

      // Shipment: REGISTERED -> RECEIVED -> IN_TRANSIT -> ARRIVED -> READY_FOR_DELIVERY
      const sh = await services.shipment.createShipment({
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        origin: 'Riyadh',
        destination: 'Aden'
      });
      await services.shipment.updateStatus({ shipmentId: sh.shipment.id, statusCode: 'RECEIVED' });
      await services.shipment.updateStatus({ shipmentId: sh.shipment.id, statusCode: 'IN_TRANSIT' });
      await services.shipment.updateStatus({
        shipmentId: sh.shipment.id,
        statusCode: 'ARRIVED',
        location: 'Aden Hub'
      });
      await services.shipment.updateStatus({
        shipmentId: sh.shipment.id,
        statusCode: 'READY_FOR_DELIVERY',
        location: 'Aden Desk'
      });

      const notifs = await services.systemQuery.listMyNotifications(false);
      const titles = notifs.map((n) => n.title);

      expect(titles).toContain('Transfer Ready for Delivery');
      expect(titles).toContain('Transfer Delivered');
      expect(titles).toContain('Transfer Returned');
      expect(titles).toContain('Transfer Cancelled');
      expect(titles).toContain('Shipment Status: ARRIVED');
      expect(titles).toContain('Shipment Status: READY_FOR_DELIVERY');
    } finally {
      await ctx.cleanup();
    }
  });

  it('reopens DB and swaps backend container cleanly on api:system:backupRestore', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ml-restore-ipc-'));
    const dbFilePath = path.join(tmpDir, 'live.db');
    const backupFilePath = path.join(tmpDir, 'snap.db');
    const backupDir = path.join(tmpDir, 'backups');

    let activeContainer: BackendContainer | null = null;
    try {
      const initialKnex = createSqliteKnex(dbFilePath);
      await initDatabase(initialKnex, {
        dbFilePath,
        backupDir,
        seedOptions: { initialAdminUsername: 'admin', initialAdminPassword: 'TestPassword!123' }
      });
      activeContainer = createBackendContainer(initialKnex, { dbFilePath, backupDir });

      const handlers = new Map<string, (event: IpcMainInvokeEvent, payload?: unknown) => Promise<IpcResponse<unknown>>>();
      const fakeIpcMain = {
        handle: (channel: string, fn: (event: IpcMainInvokeEvent, payload?: unknown) => Promise<IpcResponse<unknown>>) => {
          handlers.set(channel, fn);
        }
      } as unknown as IpcMain;
      const fakeEvent = {} as IpcMainInvokeEvent;

      registerAllIpcHandlers(
        fakeIpcMain,
        () => {
          if (!activeContainer) throw new Error('Container not initialized');
          return activeContainer;
        },
        () => true,
        {
          restoreHooks: {
            closeCurrentDb: async () => {
              if (activeContainer) {
                const dbToClose = activeContainer.db;
                activeContainer = null;
                await dbToClose.destroy();
              }
            },
            reopenDb: async (restoredPath: string) => {
              const nextKnex = createSqliteKnex(restoredPath);
              await initDatabase(nextKnex, { dbFilePath: restoredPath, backupDir });
              activeContainer = createBackendContainer(nextKnex, { dbFilePath: restoredPath, backupDir });
            }
          }
        }
      );

      // Login, create customer A, snapshot backup
      const login = handlers.get(IPC_CHANNELS.AUTH_LOGIN)!;
      const createCust = handlers.get(IPC_CHANNELS.CUSTOMER_CREATE)!;
      const searchCust = handlers.get(IPC_CHANNELS.CUSTOMER_SEARCH)!;
      const backupCreate = handlers.get(IPC_CHANNELS.SYSTEM_BACKUP_CREATE)!;
      const backupRestore = handlers.get(IPC_CHANNELS.SYSTEM_BACKUP_RESTORE)!;

      const loginRes = await login(fakeEvent, { username: 'admin', password: 'TestPassword!123' });
      expect(loginRes.success).toBe(true);

      const c1 = await createCust(fakeEvent, { fullName: 'Original Customer' });
      expect(c1.success).toBe(true);

      const snapRes = await backupCreate(fakeEvent, { targetPath: backupFilePath });
      expect(snapRes.success).toBe(true);

      // Add customer B after backup
      const c2 = await createCust(fakeEvent, { fullName: 'Post Backup Customer' });
      expect(c2.success).toBe(true);

      // Restore backup through registered IPC handler
      const restoreRes = await backupRestore(fakeEvent, { backupPath: backupFilePath });
      expect(restoreRes.success).toBe(true);
      expect(activeContainer).not.toBeNull();

      // New container requires fresh login, then queries restored DB cleanly
      const reloginRes = await login(fakeEvent, { username: 'admin', password: 'TestPassword!123' });
      expect(reloginRes.success).toBe(true);

      const afterSearch = await searchCust(fakeEvent, { pageSize: 20 });
      expect(afterSearch.success).toBe(true);
      if (afterSearch.success) {
        const names = (afterSearch.data as { rows: Array<{ fullName: string }> }).rows.map((r) => r.fullName);
        expect(names).toContain('Original Customer');
        expect(names).not.toContain('Post Backup Customer');
      }
    } finally {
      if (activeContainer) {
        await activeContainer.db.destroy();
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
