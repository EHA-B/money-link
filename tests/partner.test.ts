import { describe, expect, it } from 'vitest';
import { setupTestContext } from './helpers';

describe('Partner multi-currency accounts and settlements', () => {
  it('isolates USD and EUR balances independently and pairs settlements with cashbox atomically', async () => {
    const ctx = await setupTestContext();
    try {
      const { partner, cashbox, reconciliation } = ctx.container.services;

      const xyz = await partner.createPartner({
        name: 'XYZ Exchange Office',
        partnerType: 'OFFICE',
        city: 'Sanaa'
      });

      const usdAcc = await partner.openPartnerAccount({
        partnerId: xyz.id,
        currencyId: ctx.usdId,
        openingBalance: '500.00'
      });
      const eurAcc = await partner.openPartnerAccount({
        partnerId: xyz.id,
        currencyId: ctx.eurId,
        openingBalance: '100.00'
      });

      const usdBox = await cashbox.createCashbox({
        name: 'Settlement USD Box',
        currencyId: ctx.usdId,
        openingBalance: '2000.00'
      });

      // Receive 1000 USD from partner into USD cashbox
      const inflow = await partner.recordMovement({
        partnerAccountId: usdAcc.id,
        transactionType: 'RECEIVED_FROM_PARTNER',
        amount: '1000.00',
        cashboxId: usdBox.id,
        description: 'Settlement deposit'
      });
      expect(inflow.account.currentBalance).toBe('1500.00');
      expect((await cashbox.getCashboxBalance(usdBox.id)).currentBalance).toBe('3000.00');

      // Currency mismatch between EUR partner account and USD cashbox must fail
      await expect(
        partner.recordMovement({
          partnerAccountId: eurAcc.id,
          transactionType: 'RECEIVED_FROM_PARTNER',
          amount: '50.00',
          cashboxId: usdBox.id
        })
      ).rejects.toMatchObject({ code: 'CURRENCY_MISMATCH' });

      // Balances remain isolated
      const balances = await partner.getPartnerBalances(xyz.id);
      const usdBal = balances.find((b) => b.currencyId === ctx.usdId);
      const eurBal = balances.find((b) => b.currencyId === ctx.eurId);
      expect(usdBal?.currentBalance).toBe('1500.00');
      expect(eurBal?.currentBalance).toBe('100.00');

      // Reversal restores partner balance
      const rev = await partner.reverseMovement({
        transactionId: inflow.transaction.id,
        reason: 'Duplicate receipt'
      });
      expect(rev.account.currentBalance).toBe('500.00');

      const report = await reconciliation.runIntegrityCheck();
      expect(report.healthy).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });
});
