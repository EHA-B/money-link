import { describe, expect, it, vi } from 'vitest';
import { setupTestContext } from './helpers';

describe('Transfer delivery, XOR payout source, receiver match, feePaidBy matrix, and atomicity', () => {
  it('delivers via cashbox or partner cleanly, blocks double/wrong-receiver/dual-source delivery, and respects feePaidBy', async () => {
    const ctx = await setupTestContext();
    try {
      const { customer, partner, cashbox, transfer, delivery, reconciliation } = ctx.container.services;

      const sender = await customer.createCustomer({ fullName: 'Sender A' });
      const receiver = await customer.createCustomer({ fullName: 'Receiver B', nationalId: 'ID99887766' });
      const wrongReceiver = await customer.createCustomer({ fullName: 'Wrong Person' });
      const deliveryOffice = await partner.createPartner({ name: 'Dest Office', partnerType: 'OFFICE' });
      const payoutBox = await cashbox.createCashbox({ name: 'Payout USD', currencyId: ctx.usdId, openingBalance: '2000.00' });

      const created = await transfer.createTransfer({
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '500.00',
        cashboxId: payoutBox.id
      });
      // Cashbox now holds 2500.00

      // Delivering from PENDING must be rejected by state machine
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id,
          cashboxId: payoutBox.id
        })
      ).rejects.toMatchObject({ code: 'INVALID_TRANSFER_STATE' });

      await transfer.transitionStatus({ transferId: created.transfer.id, targetStatusCode: 'READY' });

      // Passing BOTH cashboxId AND deliveryPartnerId must be rejected (no double payout!)
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id,
          deliveryPartnerId: deliveryOffice.id,
          cashboxId: payoutBox.id
        })
      ).rejects.toThrow(/Exactly one payout source/i);

      // Passing NEITHER payout source must be rejected (no ghost delivery!)
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id
        })
      ).rejects.toThrow(/Exactly one payout source/i);

      // Delivering to wrong receiver customer must be rejected
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: wrongReceiver.id,
          cashboxId: payoutBox.id
        })
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      // Deliver fee > transferAmount must be rejected
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id,
          cashboxId: payoutBox.id,
          deliveryFee: '600.00',
          deliveryFeeCurrencyId: ctx.usdId,
          feePaidBy: 'RECEIVER'
        })
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      // Direct cashbox delivery with feePaidBy = RECEIVER deducting 10 USD -> 490 USD delivered
      const delivered = await delivery.deliverTransfer({
        transferId: created.transfer.id,
        receiverCustomerId: receiver.id,
        deliveryFee: '10.00',
        deliveryFeeCurrencyId: ctx.usdId,
        feePaidBy: 'RECEIVER',
        amountDelivered: '490.00',
        cashboxId: payoutBox.id
      });

      const sessionUser = ctx.container.services.auth.getCurrentSession()?.user;
      expect(delivered.transfer.statusCode).toBe('DELIVERED');
      expect(Number(delivered.delivery?.amountDelivered)).toBe(490);
      expect(delivered.delivery?.deliveredBy).toBe(sessionUser?.id);
      expect((await cashbox.getCashboxBalance(payoutBox.id)).currentBalance).toBe('2010.00');

      // Audit log must mask national ID
      const audits = await ctx.container.services.systemQuery.listAuditLogs({ tableName: 'transfer_deliveries' });
      const auditJson = JSON.stringify(audits.rows);
      expect(auditJson).not.toContain('ID99887766');
      expect(auditJson).toContain('7766');

      // Double delivery must fail
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id,
          cashboxId: payoutBox.id
        })
      ).rejects.toMatchObject({ code: 'TRANSFER_ALREADY_DELIVERED' });

      // Partner payout test: partner pays out 300 USD + CENTER pays 5 USD commission
      // -> Partner balance should be +305.00 (we owe partner 300 payout + 5 commission)
      const trPartner = await transfer.createTransfer({
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '300.00',
        cashboxId: payoutBox.id
      });
      await transfer.transitionStatus({ transferId: trPartner.transfer.id, targetStatusCode: 'READY' });
      await delivery.deliverTransfer({
        transferId: trPartner.transfer.id,
        receiverCustomerId: receiver.id,
        deliveryPartnerId: deliveryOffice.id,
        deliveryFee: '5.00',
        deliveryFeeCurrencyId: ctx.usdId,
        feePaidBy: 'CENTER',
        amountDelivered: '300.00'
      });
      const partnerBalances = await partner.getPartnerBalances(deliveryOffice.id);
      expect(partnerBalances.find((b) => b.currencyId === ctx.usdId)?.currentBalance).toBe('305.00');

      // Partner payout with feePaidBy = RECEIVER MUST NOT debit partner
      const trPartnerRecv = await transfer.createTransfer({
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '100.00',
        cashboxId: payoutBox.id
      });
      await transfer.transitionStatus({ transferId: trPartnerRecv.transfer.id, targetStatusCode: 'READY' });
      await delivery.deliverTransfer({
        transferId: trPartnerRecv.transfer.id,
        receiverCustomerId: receiver.id,
        deliveryPartnerId: deliveryOffice.id,
        deliveryFee: '3.00',
        deliveryFeeCurrencyId: ctx.usdId,
        feePaidBy: 'RECEIVER',
        amountDelivered: '97.00'
      });
      const partnerBalances2 = await partner.getPartnerBalances(deliveryOffice.id);
      expect(partnerBalances2.find((b) => b.currencyId === ctx.usdId)?.currentBalance).toBe('402.00');

      const report = await reconciliation.runIntegrityCheck();
      expect(report.healthy).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });

  it('rolls back delivery if status update fails (atomicity)', async () => {
    const ctx = await setupTestContext();
    try {
      const { customer, cashbox, transfer, delivery } = ctx.container.services;
      const sender = await customer.createCustomer({ fullName: 'Sender One' });
      const receiver = await customer.createCustomer({ fullName: 'Receiver One' });
      const box = await cashbox.createCashbox({ name: 'Atom USD', currencyId: ctx.usdId, openingBalance: '500.00' });

      const created = await transfer.createTransfer({
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '100.00',
        cashboxId: box.id
      });
      await transfer.transitionStatus({ transferId: created.transfer.id, targetStatusCode: 'READY' });

      const spy = vi
        .spyOn(ctx.container.repositories.transfer, 'updateStatus')
        .mockRejectedValueOnce(new Error('Simulated status update failure'));

      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id,
          cashboxId: box.id
        })
      ).rejects.toThrow();

      spy.mockRestore();

      const reloaded = await transfer.getTransferById(created.transfer.id);
      expect(reloaded.transfer.statusCode).toBe('READY');
      expect(reloaded.delivery).toBeNull();
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('600.00');
    } finally {
      await ctx.cleanup();
    }
  });
});
