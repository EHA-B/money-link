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
import { PartnerRepository } from '../repositories/partner.repository';
import { TransferRepository } from '../repositories/transfer.repository';
import { computeLedgerBalance } from '../utils/ledger';
import { compareMoney } from '../utils/money';

export class ReconciliationService {
  constructor(
    private readonly db: Knex,
    private readonly cashboxRepo: CashboxRepository,
    private readonly partnerRepo: PartnerRepository,
    private readonly transferRepo: TransferRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService
  ) {}

  async reconcileCashboxes(): Promise<CashboxReconciliationItem[]> {
    const rawCashboxes = await this.cashboxRepo.listRaw(true);
    const items: CashboxReconciliationItem[] = [];

    for (const cb of rawCashboxes) {
      const dp = Number(cb.decimal_places ?? 2);
      const txs = await this.cashboxRepo.listTransactionsByCashbox(cb.id);
      const summary = computeLedgerBalance(
        cb.opening_balance,
        txs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transactionType })),
        dp
      );
      const issues: string[] = [];
      if (compareMoney(summary.balance, 0) < 0) {
        issues.push(`Negative cashbox balance detected: ${summary.balance}`);
      }
      const txIds = new Set(txs.map((t) => t.id));
      for (const tx of txs) {
        if (tx.reversedTransactionId != null && !txIds.has(tx.reversedTransactionId)) {
          issues.push(`Orphan reversal TX #${tx.id} references missing TX #${tx.reversedTransactionId}`);
        }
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
      const summary = computeLedgerBalance(
        acc.opening_balance,
        txs.map((t) => ({ direction: t.direction, amount: t.amount, transactionType: t.transactionType })),
        dp
      );
      const issues: string[] = [];
      const txIds = new Set(txs.map((t) => t.id));
      for (const tx of txs) {
        if (tx.reversedTransactionId != null && !txIds.has(tx.reversedTransactionId)) {
          issues.push(`Orphan partner reversal TX #${tx.id} references missing TX #${tx.reversedTransactionId}`);
        }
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

      if (tr.statusCode === 'CANCELLED') {
        const cbTxs = await this.cashboxRepo.listTransactionsByTransferId(tr.id);
        const cbReversedIds = new Set(
          cbTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
        );
        for (const tx of cbTxs) {
          if (tx.transactionType !== 'REVERSAL' && !cbReversedIds.has(tx.id)) {
            issues.push(`Cancelled transfer has unreversed cashbox TX #${tx.id}`);
          }
        }
        const pTxs = await this.partnerRepo.listTransactionsByTransferId(tr.id);
        const pReversedIds = new Set(
          pTxs.filter((t) => t.reversedTransactionId != null).map((t) => t.reversedTransactionId as number)
        );
        for (const tx of pTxs) {
          if (tx.transactionType !== 'REVERSAL' && !pReversedIds.has(tx.id)) {
            issues.push(`Cancelled transfer has unreversed partner TX #${tx.id}`);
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

  async runIntegrityCheck(): Promise<ReconciliationReportDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['REPORT_VIEW', 'SETTINGS_MANAGE']);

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

    const [cashboxes, partners, transferIssues] = await Promise.all([
      this.reconcileCashboxes(),
      this.reconcilePartners(),
      this.reconcileTransfers()
    ]);

    const healthy =
      (sqliteIntegrity === 'ok' || sqliteIntegrity === 'n/a') &&
      foreignKeyViolations === 0 &&
      cashboxes.every((c) => c.issues.length === 0) &&
      partners.every((p) => p.issues.length === 0) &&
      transferIssues.length === 0;

    return {
      checkedAt: new Date().toISOString(),
      sqliteIntegrity,
      foreignKeyViolations,
      cashboxes,
      partners,
      transferIssues,
      healthy
    };
  }
}
