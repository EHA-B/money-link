import type { Knex } from 'knex';
import type { AuditLogDto, DashboardSummaryDto, NotificationDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { CashboxRepository } from '../repositories/cashbox.repository';
import { PartnerRepository } from '../repositories/partner.repository';
import { AuditRepository, NotificationRepository } from '../repositories/system.repository';
import { MoneyDecimal, toStorageString } from '../utils/money';
import { auditListSchema } from '../validators/system.validator';

export class SystemQueryService {
  constructor(
    private readonly auditRepo: AuditRepository,
    private readonly notificationRepo: NotificationRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly db?: Knex,
    private readonly cashboxRepo?: CashboxRepository,
    private readonly partnerRepo?: PartnerRepository
  ) {}

  async listAuditLogs(input: unknown): Promise<PaginatedResult<AuditLogDto>> {
    const user = this.session.requireCurrentUser();
    // Strictly separated from REPORT_VIEW — only AUDIT_VIEW may inspect audit logs
    this.authz.requirePermission(user, 'AUDIT_VIEW');
    const parsed = auditListSchema.parse(input ?? {});
    return this.auditRepo.list(parsed);
  }

  async getDashboardSummary(): Promise<DashboardSummaryDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'REPORT_VIEW');

    if (!this.db || !this.cashboxRepo) {
      throw new Error('Dashboard summary dependencies not configured');
    }

    const [
      customersRow,
      partnersRow,
      transfersTotalRow,
      transfersByStatus,
      shipmentsActiveRow,
      invoicesIssuedRow,
      rawCashboxes
    ] = await Promise.all([
      this.db('customers').where({ is_active: 1 }).count<{ cnt: string | number }>('* as cnt').first(),
      this.db('external_partners').where({ is_active: 1 }).count<{ cnt: string | number }>('* as cnt').first(),
      this.db('transfers').count<{ cnt: string | number }>('* as cnt').first(),
      this.db('transfers')
        .join('transfer_statuses', 'transfers.status_id', 'transfer_statuses.id')
        .groupBy('transfer_statuses.code')
        .select('transfer_statuses.code')
        .count<{ cnt: string | number }>('* as cnt'),
      this.db('shipments')
        .join('shipment_statuses', 'shipments.status_id', 'shipment_statuses.id')
        .whereNotIn('shipment_statuses.code', ['DELIVERED', 'CANCELLED', 'RETURNED'])
        .count<{ cnt: string | number }>('* as cnt')
        .first(),
      this.db('invoices').where({ status: 'ISSUED' }).count<{ cnt: string | number }>('* as cnt').first(),
      this.cashboxRepo.listRaw(false)
    ]);

    const statusCounts = new Map<string, number>();
    for (const r of transfersByStatus as unknown as Array<{ code: string; cnt: string | number }>) {
      statusCounts.set(r.code, Number(r.cnt));
    }

    const cashboxDtos = await Promise.all(rawCashboxes.map((cb) => this.cashboxRepo!.hydrateDto(cb)));

    let partnerBalancesByCurrency: DashboardSummaryDto['partnerBalancesByCurrency'];
    if (this.partnerRepo && this.authz.hasPermission(user, 'PARTNER_BALANCE_VIEW')) {
      const accounts = await this.partnerRepo.listAllAccounts();
      const hydrated = await Promise.all(accounts.map((a) => this.partnerRepo!.hydrateAccountDto(a)));
      const totals = new Map<number, { currencyCode?: string; sum: ReturnType<typeof MoneyDecimal>; dp: number }>();
      for (let i = 0; i < hydrated.length; i += 1) {
        const dto = hydrated[i]!;
        const dp = Number(accounts[i]?.decimal_places ?? 2);
        const existing = totals.get(dto.currencyId);
        if (existing) {
          existing.sum = existing.sum.plus(dto.currentBalance);
        } else {
          totals.set(dto.currencyId, {
            currencyCode: dto.currencyCode,
            sum: new MoneyDecimal(dto.currentBalance),
            dp
          });
        }
      }
      partnerBalancesByCurrency = [...totals.entries()].map(([currencyId, v]) => ({
        currencyId,
        currencyCode: v.currencyCode,
        totalBalance: toStorageString(v.sum, v.dp)
      }));
    }

    return {
      generatedAt: new Date().toISOString(),
      counts: {
        customers: Number(customersRow?.cnt ?? 0),
        partners: Number(partnersRow?.cnt ?? 0),
        transfersTotal: Number(transfersTotalRow?.cnt ?? 0),
        transfersPending: statusCounts.get('PENDING') ?? 0,
        transfersReady: statusCounts.get('READY') ?? 0,
        transfersDelivered: statusCounts.get('DELIVERED') ?? 0,
        shipmentsActive: Number(shipmentsActiveRow?.cnt ?? 0),
        invoicesIssued: Number(invoicesIssuedRow?.cnt ?? 0)
      },
      cashboxes: cashboxDtos.map((cb) => ({
        cashboxId: cb.id,
        name: cb.name,
        currencyId: cb.currencyId,
        currencyCode: cb.currencyCode,
        currentBalance: cb.currentBalance
      })),
      ...(partnerBalancesByCurrency ? { partnerBalancesByCurrency } : {})
    };
  }

  async listMyNotifications(unreadOnly = false): Promise<NotificationDto[]> {
    const user = this.session.requireCurrentUser();
    return this.notificationRepo.listForUser(user.id, unreadOnly);
  }

  async markNotificationRead(notificationId: number): Promise<{ updated: boolean }> {
    const user = this.session.requireCurrentUser();
    const count = await this.notificationRepo.markRead(notificationId, user.id);
    return { updated: count > 0 };
  }
}
