import { describe, expect, it, vi } from 'vitest';
import { setupTestContext } from './helpers';

describe('Transfers lifecycle, exchange rate immutability, idempotency, and atomicity', () => {
  it('freezes exchange rate, deduplicates idempotency keys, enforces state machine, and compensates on cancel', async () => {
    const ctx = await setupTestContext();
    try {
      const { customer, cashbox, reference, transfer, reconciliation } = ctx.container.services;

      const sender = await customer.createCustomer({ fullName: 'Ali Sender', phone: '777000111' });
      const receiver = await customer.createCustomer({ fullName: 'Omar Receiver', phone: '777000222' });
      const box = await cashbox.createCashbox({ name: 'Teller USD', currencyId: ctx.usdId, openingBalance: '0.00' });

      await reference.recordExchangeRate({
        fromCurrencyId: ctx.usdId,
        toCurrencyId: ctx.yerId,
        rate: '1500'
      });

      const created = await transfer.createTransfer({
        transferType: 'LOCAL',
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.yerId,
        sourceAmount: '100.00',
        cashboxId: box.id,
        idempotencyKey: 'xfer-key-001'
      });

      expect(Number(created.transfer.exchangeRate)).toBe(1500);
      expect(Number(created.transfer.destinationAmount)).toBe(150000);
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('100.00');

      // Duplicate idempotency key returns the exact same transfer without double-posting cashbox
      const duplicate = await transfer.createTransfer({
        transferType: 'LOCAL',
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.yerId,
        sourceAmount: '100.00',
        cashboxId: box.id,
        idempotencyKey: 'xfer-key-001'
      });
      expect(duplicate.transfer.id).toBe(created.transfer.id);
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('100.00');

      // Later exchange rate change MUST NOT affect old transfer (Rule 18)
      await reference.recordExchangeRate({
        fromCurrencyId: ctx.usdId,
        toCurrencyId: ctx.yerId,
        rate: '1650'
      });
      const reloaded = await transfer.getTransferById(created.transfer.id);
      expect(Number(reloaded.transfer.exchangeRate)).toBe(1500);
      expect(Number(reloaded.transfer.destinationAmount)).toBe(150000);

      // Cancel creates compensating reversal in cashbox, never deletes transfer (Rule 9)
      const cancelled = await transfer.cancelTransfer({
        transferId: created.transfer.id,
        reason: 'Sender requested refund'
      });
      expect(cancelled.transfer.statusCode).toBe('CANCELLED');
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('0.00');

      // Cannot transition CANCELLED -> PROCESSING (Rule 32)
      await expect(
        transfer.transitionStatus({
          transferId: created.transfer.id,
          targetStatusCode: 'PROCESSING'
        })
      ).rejects.toMatchObject({ code: 'INVALID_TRANSFER_STATE' });

      const report = await reconciliation.runIntegrityCheck();
      expect(report.healthy).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });

  it('rolls back entire transfer transaction if ledger step fails (atomicity)', async () => {
    const ctx = await setupTestContext();
    try {
      const { customer, cashbox, transfer } = ctx.container.services;
      const sender = await customer.createCustomer({ fullName: 'Atomic Sender' });
      const box = await cashbox.createCashbox({ name: 'Atomic USD', currencyId: ctx.usdId, openingBalance: '0.00' });

      const spy = vi
        .spyOn(ctx.container.repositories.cashbox, 'insertTransaction')
        .mockRejectedValueOnce(new Error('Simulated failure during cashbox write'));

      await expect(
        transfer.createTransfer({
          senderCustomerId: sender.id,
          sourceCurrencyId: ctx.usdId,
          destinationCurrencyId: ctx.usdId,
          sourceAmount: '250.00',
          cashboxId: box.id
        })
      ).rejects.toThrow();

      spy.mockRestore();

      const transferCount = await ctx.db('transfers').count<{ cnt: number }>('* as cnt').first();
      const historyCount = await ctx.db('transfer_status_history').count<{ cnt: number }>('* as cnt').first();
      expect(Number(transferCount?.cnt)).toBe(0);
      expect(Number(historyCount?.cnt)).toBe(0);
    } finally {
      await ctx.cleanup();
    }
  });
});
