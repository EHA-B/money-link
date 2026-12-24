import { describe, expect, it, vi } from 'vitest';
import { setupTestContext } from './helpers';

describe('Transfers lifecycle, fees, RETURNED state, exchange rates, invoices, shipments', () => {
  it('freezes exchange rate, posts feeAmount, enforces state machine including RETURNED, and compensates on cancel', async () => {
    const ctx = await setupTestContext();
    try {
      const { customer, cashbox, reference, transfer, partner, invoice, shipment, reconciliation } =
        ctx.container.services;

      const sender = await customer.createCustomer({ fullName: 'Ali Sender', phone: '777000111' });
      const receiver = await customer.createCustomer({ fullName: 'Omar Receiver', phone: '777000222' });
      const box = await cashbox.createCashbox({ name: 'Teller USD', currencyId: ctx.usdId, openingBalance: '0.00' });
      const p = await partner.createPartner({ name: 'Test Partner', partnerType: 'OFFICE' });
      const revCat = await reference.createCategory({ name: 'Transfer Fee Rev', categoryType: 'REVENUE' });

      // Record current rate and a FUTURE rate -> getLatestExchangeRate MUST ignore future rate
      await reference.recordExchangeRate({
        fromCurrencyId: ctx.usdId,
        toCurrencyId: ctx.yerId,
        rate: '1500'
      });
      await reference.recordExchangeRate({
        fromCurrencyId: ctx.usdId,
        toCurrencyId: ctx.yerId,
        rate: '9999',
        effectiveAt: new Date(Date.now() + 86_400_000).toISOString()
      });

      const latestRate = await reference.getLatestExchangeRate({
        fromCurrencyId: ctx.usdId,
        toCurrencyId: ctx.yerId
      });
      expect(Number(latestRate.rate)).toBe(1500);

      // Reject customer transfer with NO cashboxId
      await expect(
        transfer.createTransfer({
          senderCustomerId: sender.id,
          receiverCustomerId: receiver.id,
          sourceCurrencyId: ctx.usdId,
          destinationCurrencyId: ctx.yerId,
          sourceAmount: '100.00'
        })
      ).rejects.toThrow(/cashboxId is required/i);

      // Reject partner transfer WITH cashboxId
      await expect(
        transfer.createTransfer({
          senderPartnerId: p.id,
          receiverCustomerId: receiver.id,
          sourceCurrencyId: ctx.usdId,
          destinationCurrencyId: ctx.usdId,
          sourceAmount: '100.00',
          cashboxId: box.id
        })
      ).rejects.toThrow(/Cannot specify both senderPartnerId and cashboxId/i);

      const created = await transfer.createTransfer({
        transferType: 'LOCAL',
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.yerId,
        sourceAmount: '100.00',
        feeAmount: '5.00',
        cashboxId: box.id,
        idempotencyKey: 'xfer-key-001'
      });

      // Sequential document number TR-YYYY-00001
      expect(created.transfer.transferNumber).toMatch(/^TR-\d{4}-00001$/);
      expect(created.transfer.senderCustomerName).toBe('Ali Sender');
      expect(created.transfer.receiverCustomerName).toBe('Omar Receiver');
      expect(created.transfer.sourceCurrencyCode).toBe('USD');
      expect(created.transfer.destinationCurrencyCode).toBe('YER');
      expect(Number(created.transfer.exchangeRate)).toBe(1500);
      expect(Number(created.transfer.destinationAmount)).toBe(150000);
      // Both sourceAmount (100.00) AND feeAmount (5.00) posted atomically!
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('105.00');

      // Search by query string works across joined names
      const searchRes = await transfer.searchTransfers({ query: 'Ali Sender', page: 1, pageSize: 10 });
      expect(searchRes.rows).toHaveLength(1);
      expect(searchRes.rows[0]?.id).toBe(created.transfer.id);

      // Duplicate idempotency key returns the exact same transfer without double-posting
      const duplicate = await transfer.createTransfer({
        transferType: 'LOCAL',
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.yerId,
        sourceAmount: '100.00',
        feeAmount: '5.00',
        cashboxId: box.id,
        idempotencyKey: 'xfer-key-001'
      });
      expect(duplicate.transfer.id).toBe(created.transfer.id);
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('105.00');

      // Changing decimalPlaces of a currency already in use must fail
      await expect(
        reference.updateCurrency({ id: ctx.usdId, decimalPlaces: 3 })
      ).rejects.toMatchObject({ code: 'HAS_DEPENDENCIES' });

      // Cancel creates compensating reversals for BOTH principal and fee
      const cancelled = await transfer.cancelTransfer({
        transferId: created.transfer.id,
        reason: 'Sender requested refund'
      });
      expect(cancelled.transfer.statusCode).toBe('CANCELLED');
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('0.00');

      // Cannot add charge to a CANCELLED transfer
      await expect(
        transfer.addCharge({
          transferId: created.transfer.id,
          categoryId: revCat.id,
          chargeType: 'REVENUE',
          amount: '10.00',
          currencyId: ctx.usdId,
          cashboxId: box.id
        })
      ).rejects.toMatchObject({ code: 'INVALID_TRANSFER_STATE' });

      // Cannot transition CANCELLED -> PROCESSING
      await expect(
        transfer.transitionStatus({
          transferId: created.transfer.id,
          targetStatusCode: 'PROCESSING'
        })
      ).rejects.toMatchObject({ code: 'INVALID_TRANSFER_STATE' });

      // Create second transfer and transition READY -> RETURNED with compensating reversal
      const tr2 = await transfer.createTransfer({
        transferType: 'LOCAL',
        senderCustomerId: sender.id,
        receiverCustomerId: receiver.id,
        sourceCurrencyId: ctx.usdId,
        destinationCurrencyId: ctx.usdId,
        sourceAmount: '200.00',
        cashboxId: box.id
      });
      expect(tr2.transfer.transferNumber).toMatch(/^TR-\d{4}-00002$/);
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('200.00');
      await transfer.transitionStatus({ transferId: tr2.transfer.id, targetStatusCode: 'READY' });
      const returned = await transfer.transitionStatus({
        transferId: tr2.transfer.id,
        targetStatusCode: 'RETURNED',
        reason: 'Receiver unclaimed'
      });
      expect(returned.transfer.statusCode).toBe('RETURNED');
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('0.00');

      // Symmetric invoice rounding: 10 x 1.004 rounds unitPrice to 1.00 -> 10.00 (never 10.04)
      const inv = await invoice.createInvoice({
        customerId: sender.id,
        currencyId: ctx.usdId,
        items: [{ description: 'Test Item', quantity: '10', unitPrice: '1.004' }]
      });
      expect(inv.invoiceNumber).toMatch(/^INV-\d{4}-00001$/);
      expect(inv.items?.[0]?.unitPrice).toBe('1.00');
      expect(inv.items?.[0]?.amount).toBe('10.00');
      expect(inv.subtotal).toBe('10.00');
      expect(inv.total).toBe('10.00');

      // Shipment requires currencyId when shippingFee > 0
      await expect(
        shipment.createShipment({
          senderCustomerId: sender.id,
          shippingFee: '25.00'
        })
      ).rejects.toThrow(/currencyId is required/i);

      const sh = await shipment.createShipment({
        senderCustomerId: sender.id,
        shippingFee: '25.00',
        currencyId: ctx.usdId,
        cashboxId: box.id,
        destination: 'Aden'
      });
      expect(sh.shipment.trackingNumber).toMatch(/^SH-\d{4}-00001$/);
      expect(sh.shipment.currencyCode).toBe('USD');
      expect((await cashbox.getCashboxBalance(box.id)).currentBalance).toBe('25.00');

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
