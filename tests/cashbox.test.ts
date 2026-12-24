import { describe, expect, it } from 'vitest';
import { setupTestContext } from './helpers';

describe('Cashbox append-only ledger', () => {
  it('supports revenue, expense, insufficient-balance guard, internal transfer dual reversal, filtered statement, and reconciliation', async () => {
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
      expect(xfer.outTransaction.transferGroupId).toBeTruthy();
      expect(xfer.outTransaction.transferGroupId).toBe(xfer.inTransaction.transferGroupId);

      // Reversing ONE leg of internal transfer MUST atomically reverse BOTH cashboxes
      const dualRev = await cashbox.reverseMovement({
        transactionId: xfer.outTransaction.id,
        reason: 'Wrong destination branch'
      });
      expect(dualRev.pairedReversal).toBeDefined();
      expect((await cashbox.getCashboxBalance(mainUsd.id)).currentBalance).toBe('1250.50');
      expect((await cashbox.getCashboxBalance(branchUsd.id)).currentBalance).toBe('0.00');

      // Reversing the other leg afterwards must be rejected
      await expect(
        cashbox.reverseMovement({
          transactionId: xfer.inTransaction.id,
          reason: 'Retry on paired leg'
        })
      ).rejects.toMatchObject({ code: 'ALREADY_REVERSED' });

      // Reverse revenue -> Main 1000.00
      const reversed = await cashbox.reverseMovement({
        transactionId: rev.transaction.id,
        reason: 'Entered twice by mistake'
      });
      expect(reversed.cashbox.currentBalance).toBe('1000.00');

      // Double reversal must be blocked
      await expect(
        cashbox.reverseMovement({
          transactionId: rev.transaction.id,
          reason: 'Retry reversal'
        })
      ).rejects.toMatchObject({ code: 'ALREADY_REVERSED' });

      // Filtered statement with fromDate must preserve openingBalanceBeforeFromDate and paginate
      const cutoff = new Date(Date.now() + 1000).toISOString();
      await new Promise((r) => setTimeout(r, 1050));
      await cashbox.recordMovement({
        cashboxId: mainUsd.id,
        transactionType: 'REVENUE',
        amount: '50.00',
        description: 'After cutoff'
      });
      const stmt = await cashbox.getStatement(mainUsd.id, {
        fromDate: cutoff,
        page: 1,
        pageSize: 10
      });
      expect(stmt.openingBalanceBeforeFromDate).toBe('1000.00');
      expect(stmt.total).toBe(1);
      expect(stmt.entries[0]?.runningBalance).toBe('1050.00');

      const fullStmtPage1 = await cashbox.getStatement(mainUsd.id, { page: 1, pageSize: 2 });
      expect(fullStmtPage1.entries).toHaveLength(2);
      expect(fullStmtPage1.total).toBeGreaterThanOrEqual(4);
      expect(fullStmtPage1.totalPages).toBeGreaterThanOrEqual(2);

      const report = await reconciliation.runIntegrityCheck();
      expect(report.healthy).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });
});
