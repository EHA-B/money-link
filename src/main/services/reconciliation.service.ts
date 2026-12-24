import type { Knex } from 'knex';
import type {
  CashboxReconciliationItem,
  PartnerReconciliationItem,
  ReconciliationReportDto,
  TransferReconciliationItem
} from '../../shared/types/domain.types';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { isSqlite } from '../db/dialect';
import { CashboxRepository } from '../repositories/cashbox.repository';
import { InvoiceRepository } from '../repositories/invoice.repository';
import { PartnerRepository } from '../repositories/partner.repository';
import { ShipmentRepository } from '../repositories/shipment.repository';
import { TransferRepository } from '../repositories/transfer.repository';
import { assertValidLedgerDirection, computeLedgerBalance, oppositeDirection } from '../utils/ledger';
import { compareMoney, MoneyDecimal, mulMoney, subMoney, toStorageString } from '../utils/money';

export class ReconciliationService {
  constructor(
    private readonly db: Knex,
    private readonly cashboxRepo: CashboxRepository,
    private readonly partnerRepo: PartnerRepository,
    private readonly transferRepo: TransferRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly invoiceRepo?: InvoiceRepository,
    private readonly shipmentRepo?: ShipmentRepository
  ) {}

  async reconcileCashboxes(): Promise<CashboxReconciliationItem[]> {
    const rawCashboxes = await this.cashboxRepo.listRaw(true);
    const items: CashboxReconciliationItem[] = [];

    for (const cb of rawCashboxes) {
      const dp = Number(cb.decimal_places ?? 2);
      const txs = await this.cashboxRepo.listTransactionsByCashbox(cb.id);
      const issues: string[] = [];

      const byId = new Map(txs.map((t) => [t.id, t]));
      const reversedTargetCount = new Map<number, number>();
      let openingRowsCount = 0;

      for (const tx of txs) {
        if (tx.transactionType === 'OPENING_BALANCE') {
          openingRowsCount += 1;
        }
        try {
          assertValidLedgerDirection('cashbox', tx.transactionType, tx.direction);
        } catch (err) {
          issues.push(`TX #${tx.id} invalid direction: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (tx.reversedTransactionId != null) {
          if (tx.reversedTransactionId === tx.id) {
            issues.push(`TX #${tx.id} reverses itself`);
          }
          reversedTargetCount.set(
            tx.reversedTransactionId,
            (reversedTargetCount.get(tx.reversedTransactionId) ?? 0) + 1
          );
          const target = byId.get(tx.reversedTransactionId);
          if (!target) {
            issues.push(`Orphan reversal TX #${tx.id} references missing TX #${tx.reversedTransactionId}`);
          } else {
            if (compareMoney(target.amount, tx.amount) !== 0) {
              issues.push(`Reversal TX #${tx.id} amount (${tx.amount}) mismatches original TX #${target.id} (${target.amount})`);
            }
            if (tx.direction !== oppositeDirection(target.direction)) {
              issues.push(`Reversal TX #${tx.id} direction (${tx.direction}) is not opposite of TX #${target.id} (${target.direction})`);
            }
          }
        }
      }

      if (openingRowsCount > 1) {
        issues.push(`Cashbox has ${openingRowsCount} OPENING_BALANCE rows (expected at most 1)`);
      }

      for (const [targetId, cnt] of reversedTargetCount.entries()) {
        if (cnt > 1) {
          issues.push(`Duplicate reversal: TX #${targetId} was reversed ${cnt} times`);
        }
      }

      let summary = { totalIn: '0.00', totalOut: '0.00', balance: '0.00' };
      try {
        summary = computeLedgerBalance(
          cb.opening_balance,
          txs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transactionType })),
          dp
        );
        if (compareMoney(summary.balance, 0) < 0) {
          issues.push(`Negative cashbox balance detected: ${summary.balance}`);
        }
      } catch (err) {
        issues.push(`Balance calculation failed: ${err instanceof Error ? err.message : String(err)}`);
      }

      items.push({
        cashboxId: cb.id,
        name: cb.name,
        currencyId: cb.currency_id,
        openingBalance: String(cb.opening_balance),
        totalIn: summary.totalIn,
        totalOut: summary.totalOut,
        calculatedBalance: summary.balance,
        issues
      });
    }

    return items;
  }

  async reconcilePartners(): Promise<PartnerReconciliationItem[]> {
    const accounts = await this.partnerRepo.listAllAccounts();
    const items: PartnerReconciliationItem[] = [];

    for (const acc of accounts) {
      const dp = Number(acc.decimal_places ?? 2);
      const txs = await this.partnerRepo.listTransactionsByAccount(acc.id);
      const issues: string[] = [];

      const byId = new Map(txs.map((t) => [t.id, t]));
      const reversedTargetCount = new Map<number, number>();
      let openingRowsCount = 0;

      for (const tx of txs) {
        if (tx.transactionType === 'OPENING_BALANCE') {
          openingRowsCount += 1;
        }
        try {
          assertValidLedgerDirection('partner', tx.transactionType, tx.direction);
        } catch (err) {
          issues.push(`TX #${tx.id} invalid direction: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (tx.reversedTransactionId != null) {
          if (tx.reversedTransactionId === tx.id) {
            issues.push(`TX #${tx.id} reverses itself`);
          }
          reversedTargetCount.set(
            tx.reversedTransactionId,
            (reversedTargetCount.get(tx.reversedTransactionId) ?? 0) + 1
          );
          const target = byId.get(tx.reversedTransactionId);
          if (!target) {
            issues.push(`Orphan partner reversal TX #${tx.id} references missing TX #${tx.reversedTransactionId}`);
          } else {
            if (compareMoney(target.amount, tx.amount) !== 0) {
              issues.push(`Partner reversal TX #${tx.id} amount (${tx.amount}) mismatches TX #${target.id} (${target.amount})`);
            }
            if (tx.direction !== oppositeDirection(target.direction)) {
              issues.push(`Partner reversal TX #${tx.id} direction mismatches TX #${target.id}`);
            }
          }
        }
      }

      if (openingRowsCount > 1) {
        issues.push(`Partner account has ${openingRowsCount} OPENING_BALANCE rows (expected at most 1)`);
      }

      for (const [targetId, cnt] of reversedTargetCount.entries()) {
        if (cnt > 1) {
          issues.push(`Duplicate partner reversal: TX #${targetId} was reversed ${cnt} times`);
        }
      }

      let summary = { totalIn: '0.00', totalOut: '0.00', balance: '0.00' };
      try {
        summary = computeLedgerBalance(
          acc.opening_balance,
          txs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transactionType })),
          dp
        );
      } catch (err) {
        issues.push(`Partner balance calculation failed: ${err instanceof Error ? err.message : String(err)}`);
      }

      items.push({
        partnerAccountId: acc.id,
        partnerId: acc.partner_id,
        currencyId: acc.currency_id,
        openingBalance: String(acc.opening_balance),
        totalIn: summary.totalIn,
        totalOut: summary.totalOut,
        calculatedBalance: summary.balance,
        issues
      });
    }

    return items;
  }

  async reconcileTransfers(): Promise<TransferReconciliationItem[]> {
    const transfers = await this.transferRepo.listAllForReconciliation();
    const issueItems: TransferReconciliationItem[] = [];

    for (const tr of transfers) {
      const issues: string[] = [];
      const history = await this.transferRepo.getStatusHistory(tr.id);
      if (history.length === 0) {
        issues.push('Transfer has no status history rows');
      }

      const delivery = await this.transferRepo.findDeliveryByTransferId(tr.id);
      if (tr.statusCode === 'DELIVERED' && !delivery) {
        issues.push('Transfer is marked DELIVERED but has no transfer_deliveries record');
      }
      if (tr.statusCode !== 'DELIVERED' && tr.statusCode !== 'RETURNED' && delivery) {
        issues.push(`Transfer is ${tr.statusCode} but already has a transfer_deliveries record`);
      }
      if (delivery) {
        if (tr.receiverCustomerId != null && delivery.receiverCustomerId !== tr.receiverCustomerId) {
          issues.push('Delivery receiver_customer_id does not match transfer receiver_customer_id');
        }
        if (
          delivery.deliveryFeeCurrencyId === tr.destinationCurrencyId &&
          compareMoney(delivery.deliveryFee, delivery.transferAmount) > 0
        ) {
          issues.push('Delivery fee exceeds transfer amount');
        }
      }

      if (tr.statusCode === 'CANCELLED' || tr.statusCode === 'RETURNED') {
        const cbTxs = await this.cashboxRepo.listTransactionsByTransferId(tr.id);
        const cbReversedIds = new Set(
          cbTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
        );
        for (const tx of cbTxs) {
          if (tx.transactionType !== 'REVERSAL' && !cbReversedIds.has(tx.id)) {
            issues.push(`${tr.statusCode} transfer has unreversed cashbox TX #${tx.id}`);
          }
        }
        const pTxs = await this.partnerRepo.listTransactionsByTransferId(tr.id);
        const pReversedIds = new Set(
          pTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
        );
        for (const tx of pTxs) {
          if (tx.transactionType !== 'REVERSAL' && !pReversedIds.has(tx.id)) {
            issues.push(`${tr.statusCode} transfer has unreversed partner TX #${tx.id}`);
          }
        }
      }

      if (issues.length > 0) {
        issueItems.push({
          transferId: tr.id,
          transferNumber: tr.transferNumber,
          statusCode: tr.statusCode ?? 'UNKNOWN',
          issues
        });
      }
    }

    return issueItems;
  }

  private async reconcileCrossLedgerAndDocuments(): Promise<string[]> {
    const systemIssues: string[] = [];

    // 1. Internal cashbox transfer groups (must have balanced original legs and balanced reversal legs)
    const allCbTxs = await this.cashboxRepo.listAllTransactions();
    const cbById = new Map(allCbTxs.map((t) => [t.id, t]));
    const cbReversedIds = new Set(
      allCbTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
    );
    const groups = new Map<string, typeof allCbTxs>();
    for (const tx of allCbTxs) {
      if (!tx.transferGroupId) continue;
      const list = groups.get(tx.transferGroupId) ?? [];
      list.push(tx);
      groups.set(tx.transferGroupId, list);
    }
    for (const [groupId, legs] of groups.entries()) {
      const originals = legs.filter((l) => l.transactionType !== 'REVERSAL');
      if (originals.length !== 2) {
        systemIssues.push(`Internal cashbox transfer group ${groupId} has ${originals.length} original leg(s) (expected 2)`);
        continue;
      }
      const reversedCount = originals.filter((l) => cbReversedIds.has(l.id)).length;
      if (reversedCount === 1) {
        systemIssues.push(`Internal cashbox transfer group ${groupId} has only 1 leg reversed (unbalanced!)`);
      }
    }

    // 2. Partner-to-cashbox settlement linkage & reversal consistency
    const allPTxs = await this.partnerRepo.listAllTransactions();
    const pReversedIds = new Set(
      allPTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
    );
    for (const ptx of allPTxs) {
      if (ptx.linkedCashboxTransactionId == null) continue;
      const linkedCb = cbById.get(ptx.linkedCashboxTransactionId);
      if (!linkedCb) {
        systemIssues.push(`Partner TX #${ptx.id} references missing cashbox TX #${ptx.linkedCashboxTransactionId}`);
        continue;
      }
      if (compareMoney(ptx.amount, linkedCb.amount) !== 0) {
        systemIssues.push(`Partner TX #${ptx.id} amount (${ptx.amount}) mismatches linked cashbox TX #${linkedCb.id} (${linkedCb.amount})`);
      }
      if (ptx.transactionType !== 'REVERSAL') {
        const pRev = pReversedIds.has(ptx.id);
        const cbRev = cbReversedIds.has(linkedCb.id);
        if (pRev !== cbRev) {
          systemIssues.push(`Partner settlement TX #${ptx.id} reversal state (${pRev}) disagrees with linked cashbox TX #${linkedCb.id} (${cbRev})`);
        }
      }
    }

    // 3. Invoice item-to-total math integrity
    if (this.invoiceRepo) {
      const invoices = await this.invoiceRepo.listAllWithItemsForReconciliation();
      for (const inv of invoices) {
        const dp = inv.decimalPlaces;
        let expectedSub = new MoneyDecimal(0);
        for (const item of inv.items ?? []) {
          const expectedLine = mulMoney(item.quantity, item.unitPrice, dp);
          if (compareMoney(expectedLine, item.amount) !== 0) {
            systemIssues.push(`Invoice ${inv.invoiceNumber} item #${item.id} amount (${item.amount}) != qty * unitPrice (${toStorageString(expectedLine, dp)})`);
          }
          expectedSub = expectedSub.plus(expectedLine);
        }
        if (compareMoney(expectedSub, inv.subtotal) !== 0) {
          systemIssues.push(`Invoice ${inv.invoiceNumber} subtotal (${inv.subtotal}) != sum(items) (${toStorageString(expectedSub, dp)})`);
        }
        const expectedTotal = subMoney(inv.subtotal, inv.discount, dp);
        if (compareMoney(expectedTotal, inv.total) !== 0) {
          systemIssues.push(`Invoice ${inv.invoiceNumber} total (${inv.total}) != subtotal - discount (${toStorageString(expectedTotal, dp)})`);
        }
      }
    }

    // 4. Shipment shipping_fee requires currency_id
    if (this.shipmentRepo) {
      const shipments = await this.shipmentRepo.listAllForReconciliation();
      for (const sh of shipments) {
        if (compareMoney(sh.shippingFee, 0) > 0 && sh.currencyId == null) {
          systemIssues.push(`Shipment ${sh.trackingNumber} has shippingFee > 0 with no currencyId`);
        }
      }
    }

    return systemIssues;
  }

  async runIntegrityCheck(): Promise<ReconciliationReportDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['AUDIT_VIEW', 'SETTINGS_MANAGE']);

    let sqliteIntegrity = 'n/a';
    let foreignKeyViolations = 0;

    if (isSqlite(this.db)) {
      const intRes = await this.db.raw('PRAGMA integrity_check;');
      const intRow = Array.isArray(intRes) ? intRes[0] : intRes?.rows?.[0];
      sqliteIntegrity = String(intRow?.integrity_check ?? 'unknown');

      const fkRes = await this.db.raw('PRAGMA foreign_key_check;');
      const fkRows = Array.isArray(fkRes) ? fkRes : (fkRes?.rows ?? []);
      foreignKeyViolations = fkRows.length;
    }

    const [cashboxes, partners, transferIssues, systemIssues] = await Promise.all([
      this.reconcileCashboxes(),
      this.reconcilePartners(),
      this.reconcileTransfers(),
      this.reconcileCrossLedgerAndDocuments()
    ]);

    const healthy =
      (sqliteIntegrity === 'ok' || sqliteIntegrity === 'n/a') &&
      foreignKeyViolations === 0 &&
      cashboxes.every((c) => c.issues.length === 0) &&
      partners.every((p) => p.issues.length === 0) &&
      transferIssues.length === 0 &&
      systemIssues.length === 0;

    return {
      checkedAt: new Date().toISOString(),
      sqliteIntegrity,
      foreignKeyViolations,
      cashboxes,
      partners,
      transferIssues,
      systemIssues,
      healthy
    };
  }
}
