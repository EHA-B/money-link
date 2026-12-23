import { describe, expect, it, vi } from 'vitest';
import { setupTestContext } from './helpers';

describe('Transfer delivery, commission handling, and atomicity', () => {
  it('delivers a READY transfer atomically, sets deliveredBy from session, and blocks double delivery', async () => {
    const ctx = await setupTestContext();
    try {
      const { customer, partner, cashbox, transfer, delivery, reconciliation } = ctx.container.services;

      const sender = await customer.createCustomer({ fullName: 'Sender A' });
      const receiver = await customer.createCustomer({ fullName: 'Receiver B', nationalId: 'ID99887766' });
      const deliveryOffice = await partner.createPartner({ name: 'Dest Office', partnerType: 'OFFICE' });
      const payoutBox = await cashbox.createCashbox({ name: 'Payout USD', currencyId: ctx.usdId, openingBalance: '2000.00' });

      const created = await transfer.createTransfer({
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '500.00'
      });

      // Delivering from PENDING must be rejected by state machine
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id
        })
      ).rejects.toMatchObject({ code: 'INVALID_TRANSFER_STATE' });

      await transfer.transitionStatus({ transferId: created.transfer.id, targetStatusCode: 'READY' });

      // Deliver with feePaidBy = RECEIVER deducting 10 USD -> 490 USD delivered
      const delivered = await delivery.deliverTransfer({
        transferId: created.transfer.id,
        receiverCustomerId: receiver.id,
        deliveryPartnerId: deliveryOffice.id,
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
      expect((await cashbox.getCashboxBalance(payoutBox.id)).currentBalance).toBe('1510.00');

      // Audit log must mask national ID (Rule 35)
      const audits = await ctx.container.services.systemQuery.listAuditLogs({ tableName: 'transfer_deliveries' });
      const auditJson = JSON.stringify(audits.rows);
      expect(auditJson).not.toContain('ID99887766');
      expect(auditJson).toContain('7766');

      // Double delivery must fail
      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id
        })
      ).rejects.toMatchObject({ code: 'TRANSFER_ALREADY_DELIVERED' });

      const report = await reconciliation.runIntegrityCheck();
      expect(report.healthy).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });

  it('rolls back delivery if status update fails (atomicity)', async () => {
    const ctx = await setupTestContext();
    try {
      const { customer, transfer, delivery } = ctx.container.services;
      const sender = await customer.createCustomer({ fullName: 'Sender One' });
      const receiver = await customer.createCustomer({ fullName: 'Receiver One' });

      const created = await transfer.createTransfer({
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '100.00'
      });
      await transfer.transitionStatus({ transferId: created.transfer.id, targetStatusCode: 'READY' });

      const spy = vi
        .spyOn(ctx.container.repositories.transfer, 'updateStatus')
        .mockRejectedValueOnce(new Error('Simulated status update failure'));

      await expect(
        delivery.deliverTransfer({
          transferId: created.transfer.id,
          receiverCustomerId: receiver.id
        })
      ).rejects.toThrow();

      spy.mockRestore();

      const reloaded = await transfer.getTransferById(created.transfer.id);
      expect(reloaded.transfer.statusCode).toBe('READY');
      expect(reloaded.delivery).toBeNull();
    } finally {
      await ctx.cleanup();
    }
  });
});
