import { describe, expect, it } from 'vitest';
import { setupTestContext } from './helpers';

describe('Partner multi-currency accounts and settlements', () => {
  it('isolates USD and EUR balances, pairs settlements atomically, reverses both sides, and enforces AND RBAC', async () => {
    const ctx = await setupTestContext();
    try {
      const { partner, cashbox, reconciliation, transfer, customer, auth } = ctx.container.services;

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
      expect(inflow.transaction.linkedCashboxTransactionId).toBe(inflow.cashboxTransaction?.id);

      // Currency mismatch between EUR partner account and USD cashbox must fail
      await expect(
        partner.recordMovement({
          partnerAccountId: eurAcc.id,
          transactionType: 'RECEIVED_FROM_PARTNER',
          amount: '50.00',
          cashboxId: usdBox.id
        })
      ).rejects.toMatchObject({ code: 'CURRENCY_MISMATCH' });

      // Standalone reversal from cashbox side on a partner-linked row must be rejected
      await expect(
        cashbox.reverseMovement({
          transactionId: inflow.cashboxTransaction!.id,
          reason: 'Should be blocked'
        })
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      // Partner list includes accountsSummary without N+1
      const listRes = await partner.listPartners({ page: 1, pageSize: 10 });
      const xyzListed = listRes.rows.find((p) => p.id === xyz.id);
      expect(xyzListed?.accountsSummary).toHaveLength(2);

      // Reversal restores BOTH partner balance AND cashbox balance (no phantom $1,000!)
      const rev = await partner.reverseMovement({
        transactionId: inflow.transaction.id,
        reason: 'Duplicate receipt'
      });
      expect(rev.account.currentBalance).toBe('500.00');
      expect((await cashbox.getCashboxBalance(usdBox.id)).currentBalance).toBe('2000.00');
      expect(rev.cashboxReversal).toBeDefined();

      // Incoming partner transfer + settlement nets cleanly to starting balance
      const receiver = await customer.createCustomer({ fullName: 'Partner Recv Customer' });
      const incoming = await transfer.createTransfer({
        transferType: 'EXTERNAL',
        senderPartnerId: xyz.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '300.00'
      });
      expect(incoming.transfer.senderPartnerName).toBe('XYZ Exchange Office');
      const afterIncoming = await partner.getPartnerBalances(xyz.id);
      expect(afterIncoming.find((b) => b.currencyId === ctx.usdId)?.currentBalance).toBe('200.00');

      await partner.recordMovement({
        partnerAccountId: usdAcc.id,
        transactionType: 'RECEIVED_FROM_PARTNER',
        amount: '300.00',
        cashboxId: usdBox.id,
        description: 'Partner settles incoming transfer'
      });
      const afterSettle = await partner.getPartnerBalances(xyz.id);
      expect(afterSettle.find((b) => b.currencyId === ctx.usdId)?.currentBalance).toBe('500.00');

      // CASHIER (has CASHBOX_TRANSACTION_CREATE but NOT PARTNER_MANAGE) MUST be blocked from partner movements
      const roles = await auth.listRoles();
      const cashierRole = roles.find((r) => r.name === 'CASHIER')!;
      await auth.createUser({
        username: 'cashier_partner_test',
        password: 'CashierPassword!1',
        fullName: 'Cashier User',
        roleIds: [cashierRole.id]
      });
      await auth.logout();
      await auth.login({ username: 'cashier_partner_test', password: 'CashierPassword!1' });

      await expect(
        partner.recordMovement({
          partnerAccountId: usdAcc.id,
          transactionType: 'RECEIVED_FROM_PARTNER',
          amount: '10.00',
          cashboxId: usdBox.id
        })
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

      await auth.logout();
      await auth.login({ username: 'admin', password: 'TestPassword!123' });

      const report = await reconciliation.runIntegrityCheck();
      expect(report.healthy).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });
});
