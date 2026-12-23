import { describe, expect, it } from 'vitest';
import { setupTestContext } from './helpers';

describe('Cashbox append-only ledger', () => {
  it('supports revenue, expense, insufficient-balance guard, internal transfer, reversal, and reconciliation', async () => {
    const ctx = await setupTestContext();
    try {
      const { cashbox, reconciliation } = ctx.container.services;

      const mainUsd = await cashbox.createCashbox({
        name: 'Main USD',
        currencyId: ctx.usdId,
        openingBalance: '1000.00'
      });
      const branchUsd = await cashbox.createCashbox({
        name: 'Branch USD',
        currencyId: ctx.usdId,
        openingBalance: '0.00'
      });

      expect(mainUsd.currentBalance).toBe('1000.00');

      // Revenue +250.50 -> 1250.50
      const rev = await cashbox.recordMovement({
        cashboxId: mainUsd.id,
        transactionType: 'REVENUE',
        amount: '250.50',
        description: 'Service revenue'
      });
      expect(rev.cashbox.currentBalance).toBe('1250.50');

      // Expense exceeding balance must fail
      await expect(
        cashbox.recordMovement({
          cashboxId: mainUsd.id,
          transactionType: 'EXPENSE',
          amount: '5000.00',
          description: 'Too large'
        })
      ).rejects.toMatchObject({ code: 'INSUFFICIENT_CASHBOX_BALANCE' });

      // Internal transfer 400.00 -> Main 850.50, Branch 400.00
      const xfer = await cashbox.transferBetweenCashboxes({
        fromCashboxId: mainUsd.id,
        toCashboxId: branchUsd.id,
        amount: '400.00'
      });
      expect(xfer.fromCashbox.currentBalance).toBe('850.50');
      expect(xfer.toCashbox.currentBalance).toBe('400.00');

      // Reverse revenue -> Main 600.00
      const reversed = await cashbox.reverseMovement({
        transactionId: rev.transaction.id,
        reason: 'Entered twice by mistake'
      });
      expect(reversed.cashbox.currentBalance).toBe('600.00');

      // Double reversal must be blocked
      await expect(
        cashbox.reverseMovement({
          transactionId: rev.transaction.id,
          reason: 'Retry reversal'
        })
      ).rejects.toMatchObject({ code: 'ALREADY_REVERSED' });

      const report = await reconciliation.runIntegrityCheck();
      expect(report.healthy).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });
});
