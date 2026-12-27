import { useMemo } from 'react';
import { ShieldCheck, AlertTriangle, ArrowUpLeft, ArrowLeft, Database, Clock } from 'lucide-react';
import { StatusBadge, EmptyState } from '../components/ui';
import { formatMoney, hoursSince, TRANSFER_STATUS_META } from '../lib/format';
import type {
  AppLocale, CashboxDto, CurrencyDto, CustomerDto, DashboardSummaryDto, ExchangeRateDto, ExternalPartnerDto,
  PageKey, ReconciliationReportDto, SyncStatusDto, TransferDto
} from '../types/api';

export function DashboardPage({
  locale,
  cashboxes,
  currencies,
  rates,
  transfers,
  customers,
  partners,
  reconcile,
  dashboardSummary,
  balancesMasked,
  onNavigate,
  onOpenTransfer,
  onSeedDemo,
  seeding,
  isLiveElectron
}: {
  locale: AppLocale;
  cashboxes: CashboxDto[];
  currencies: CurrencyDto[];
  rates: ExchangeRateDto[];
  transfers: TransferDto[];
  customers: CustomerDto[];
  partners: ExternalPartnerDto[];
  reconcile: ReconciliationReportDto | null;
  syncStatus: SyncStatusDto | null;
  dashboardSummary: DashboardSummaryDto | null;
  balancesMasked: boolean;
  onNavigate: (p: PageKey) => void;
  onOpenTransfer: (transferId: number) => void;
  onSeedDemo: () => void;
  seeding: boolean;
  isLiveElectron: boolean;
}) {
  const isAr = locale === 'ar';
  const currById = useMemo(() => new Map(currencies.map((c) => [c.id, c])), [currencies]);
  const custById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const vaultByCurrency = useMemo(() => {
    const map = new Map<
      number,
      { id: number; code: string; name: string; total: number; committed: number; decimals: number }
    >();
    for (const cb of cashboxes) {
      if (!cb.isActive) continue;
      const curr = currById.get(cb.currencyId);
      const existing = map.get(cb.currencyId) ?? {
        id: cb.currencyId,
        code: cb.currencyCode ?? curr?.code ?? `#${cb.currencyId}`,
        name: curr?.name ?? cb.currencyCode ?? `#${cb.currencyId}`,
        total: 0,
        committed: 0,
        decimals: curr?.decimalPlaces ?? 2
      };
      existing.total += Number(cb.currentBalance || 0);
      map.set(cb.currencyId, existing);
    }
    for (const tr of transfers) {
      if (tr.statusCode === 'READY' || tr.statusCode === 'PROCESSING' || tr.statusCode === 'PENDING') {
        const bucket = map.get(tr.destinationCurrencyId);
        if (bucket) bucket.committed += Number(tr.destinationAmount || 0);
      }
    }
    return [...map.values()];
  }, [cashboxes, transfers, currById]);

  const readyQueue = transfers.filter((t) => t.statusCode === 'READY');
  const readyCount = dashboardSummary?.counts.transfersReady ?? readyQueue.length;
  const pendingCount = dashboardSummary?.counts.transfersPending ?? transfers.filter((t) => t.statusCode === 'PENDING' || t.statusCode === 'PROCESSING').length;
  const deliveredCount = dashboardSummary?.counts.transfersDelivered ?? transfers.filter((t) => t.statusCode === 'DELIVERED').length;
  const shipmentsActiveCount = dashboardSummary?.counts.shipmentsActive;
  const invoicesIssuedCount = dashboardSummary?.counts.invoicesIssued;
  const partnerBalances = dashboardSummary?.partnerBalancesByCurrency ?? [];

  const resolveSender = (t: TransferDto) => {
    if (t.senderCustomerId) return custById.get(t.senderCustomerId)?.fullName ?? `#${t.senderCustomerId}`;
    if (t.senderPartnerId) return partnerById.get(t.senderPartnerId)?.name ?? `#${t.senderPartnerId}`;
    return '—';
  };
  const resolveReceiver = (t: TransferDto) =>
    t.receiverCustomerId ? (custById.get(t.receiverCustomerId)?.fullName ?? `#${t.receiverCustomerId}`) : '—';

  const latestPairRates = useMemo(() => {
    const list: ExchangeRateDto[] = [];
    const seen = new Set<string>();
    for (const r of rates) {
      const k = `${r.fromCurrencyId}->${r.toCurrencyId}`;
      if (!seen.has(k)) {
        seen.add(k);
        list.push(r);
      }
    }
    return list;
  }, [rates]);

  return (
    <div className="space-y-6">
      {/* Quiet, focused header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
          {isAr ? 'لوحة الخزينة' : 'Treasury Overview'}
        </h1>

        <button
          type="button"
          onClick={() => onNavigate('system')}
          className="flex items-center gap-1.5 border px-3 py-1.5 text-[12px] font-semibold transition-colors hover:bg-[var(--bg-surface-hover)]"
          style={{
            borderRadius: 'var(--radius-control)',
            backgroundColor: !reconcile ? 'var(--state-neutral-bg)' : reconcile.healthy ? 'var(--state-success-bg)' : 'var(--state-danger-bg)',
            borderColor: !reconcile ? 'var(--state-neutral-border)' : reconcile.healthy ? 'var(--state-success-border)' : 'var(--state-danger-border)',
            color: !reconcile ? 'var(--state-neutral)' : reconcile.healthy ? 'var(--state-success)' : 'var(--state-danger)'
          }}
        >
          {!reconcile ? <ShieldCheck className="h-3.5 w-3.5" /> : reconcile.healthy ? <ShieldCheck className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
          <span>{!reconcile ? (isAr ? 'لم يُفحص بعد' : 'Unchecked') : reconcile.healthy ? (isAr ? 'الدفتر متزن' : 'Reconciled') : (isAr ? 'ملاحظات مطابقة' : 'Check Audit')}</span>
        </button>
      </div>

      {/* Empty DB onboarding (live Electron only) */}
      {isLiveElectron && cashboxes.length === 0 && transfers.length === 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border px-5 py-3.5"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent-seal)',
            borderRadius: 'var(--radius-panel)'
          }}
        >
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {isAr ? 'قاعدة بيانات جديدة — يمكنك تعبئة بيانات تجريبية للمعاينة.' : 'Empty database — load sample records to preview.'}
            </span>
          </div>
          <button type="button" disabled={seeding} onClick={onSeedDemo} className="tm-btn-primary">
            {seeding ? (isAr ? 'جارٍ التهيئة...' : 'Seeding...') : (isAr ? 'بيانات تجريبية' : 'Seed DB')}
          </button>
        </div>
      )}

      {/* Clean Per-Currency Vault Strip (2 crisp lines per cell, zero repetition!) */}
      <section aria-label={isAr ? 'أرصدة الصناديق' : 'Vault Balances'}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            {isAr ? 'أرصدة الصناديق حسب العملة' : 'Balances by Currency'}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('cashboxes')}
            className="flex items-center gap-1 text-[12px] font-semibold hover:underline"
            style={{ color: 'var(--brand-ink)' }}
          >
            <span>{isAr ? 'الصناديق' : 'Cashboxes'}</span>
            <ArrowUpLeft className="h-3.5 w-3.5" />
          </button>
        </div>

        {vaultByCurrency.length === 0 ? (
          <EmptyState
            title={isAr ? 'لا توجد صناديق' : 'No cashboxes'}
            description={isAr ? 'أضف صندوقاً لكل عملة لبدء المتابعة.' : 'Create one cashbox per currency.'}
            action={<button type="button" onClick={() => onNavigate('cashboxes')} className="tm-btn-primary">{isAr ? 'إضافة صندوق' : 'Add Cashbox'}</button>}
          />
        ) : (
          <div className="tm-verdict-strip">
            {vaultByCurrency.map((item) => {
              const free = item.total - item.committed;
              const short = free < 0;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => onNavigate('cashboxes')}
                  className="tm-verdict-cell text-start hover:bg-[var(--bg-surface-hover)]"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>{item.name}</span>
                    <span className="tm-code text-[12px]" style={{ color: 'var(--text-muted)' }}>{item.code}</span>
                  </div>
                  <div className="tm-amount mt-2 text-[23px] font-bold leading-tight">
                    {formatMoney(item.total, undefined, item.decimals, balancesMasked)}
                  </div>
                  <div className="mt-2 text-[12px]" style={{ color: short ? 'var(--state-danger)' : 'var(--text-muted)' }}>
                    {item.committed > 0 ? (
                      <>
                        {isAr ? 'المتاح بعد الحجز: ' : 'Available: '}
                        <span className="tm-amount font-semibold" style={{ color: short ? 'var(--state-danger)' : 'var(--text-secondary)' }}>
                          {formatMoney(free, undefined, item.decimals, balancesMasked)}
                        </span>
                      </>
                    ) : (
                      <span>{isAr ? 'لا توجد التزامات معلّقة' : 'No commitments'}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact server-backed status counts */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y px-4 py-2 text-[13px]" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}>
        <button type="button" onClick={() => onNavigate('transfers')} className="flex items-center gap-1.5 hover:underline">
          <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'جاهز:' : 'Ready:'}</span>
          <span className="tm-amount font-bold">{readyCount}</span>
        </button>
        <span className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
        <button type="button" onClick={() => onNavigate('transfers')} className="flex items-center gap-1.5 hover:underline">
          <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'قيد التنفيذ:' : 'Pending:'}</span>
          <span className="tm-amount font-bold">{pendingCount}</span>
        </button>
        <span className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
        <button type="button" onClick={() => onNavigate('transfers')} className="flex items-center gap-1.5 hover:underline">
          <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'مُسلّم:' : 'Delivered:'}</span>
          <span className="tm-amount font-bold">{deliveredCount}</span>
        </button>
        {shipmentsActiveCount !== undefined && (
          <>
            <span className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
            <button type="button" onClick={() => onNavigate('shipments')} className="flex items-center gap-1.5 hover:underline">
              <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'شحنات نشطة:' : 'Active Shipments:'}</span>
              <span className="tm-amount font-bold">{shipmentsActiveCount}</span>
            </button>
          </>
        )}
        {invoicesIssuedCount !== undefined && (
          <>
            <span className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
            <button type="button" onClick={() => onNavigate('customers')} className="flex items-center gap-1.5 hover:underline">
              <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'فواتير صادرة:' : 'Invoices:'}</span>
              <span className="tm-amount font-bold">{invoicesIssuedCount}</span>
            </button>
          </>
        )}
      </div>

      {partnerBalances.length > 0 && (
        <section aria-label={isAr ? 'صافي أرصدة الشركاء' : 'Partner Net Balances'}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              {isAr ? 'صافي أرصدة الشركاء حسب العملة' : 'Partner Net Balances by Currency'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('partners')}
              className="flex items-center gap-1 text-[12px] font-semibold hover:underline"
              style={{ color: 'var(--brand-ink)' }}
            >
              <span>{isAr ? 'الشركاء' : 'Partners'}</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="tm-verdict-strip">
            {partnerBalances.map((pb) => {
              const curr = currById.get(pb.currencyId);
              const code = pb.currencyCode ?? curr?.code ?? `#${pb.currencyId}`;
              return (
                <button
                  key={pb.currencyId}
                  type="button"
                  onClick={() => onNavigate('partners')}
                  className="tm-verdict-cell text-start hover:bg-[var(--bg-surface-hover)]"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {curr?.name ?? code}
                    </span>
                    <span className="tm-code text-[12px]" style={{ color: 'var(--text-muted)' }}>{code}</span>
                  </div>
                  <div className="tm-amount mt-1.5 text-[20px] font-bold leading-tight">
                    {formatMoney(pb.totalBalance, undefined, curr?.decimalPlaces ?? 2, balancesMasked)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Split: Ready Queue (8) + FX Board (4) */}
      <div className="grid gap-6 xl:grid-cols-12">
        <section className="tm-sheet overflow-hidden xl:col-span-8">
          <div className="flex items-center justify-between border-b px-5 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="text-[14px] font-bold" style={{ color: 'var(--text-primary)' }}>
              {isAr ? 'جاهز للتسليم' : 'Ready for Payout'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('transfers')}
              className="text-[12px] font-semibold hover:underline"
              style={{ color: 'var(--brand-ink)' }}
            >
              {isAr ? 'الكل' : 'View all'}
            </button>
          </div>

          {readyQueue.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title={isAr ? 'لا توجد حوالات جاهزة' : 'Queue is clear'}
                description={isAr ? 'الحوالات الجاهزة للتسليم ستظهر هنا.' : 'Ready transfers appear here.'}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-[13px]">
                <thead>
                  <tr className="border-b text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                    <th className="px-4 py-2 text-start font-semibold">{isAr ? 'المرجع' : 'Ref'}</th>
                    <th className="px-4 py-2 text-start font-semibold">{isAr ? 'المستلم / المرسل' : 'Receiver / Sender'}</th>
                    <th className="px-4 py-2 text-end font-semibold">{isAr ? 'صافي التسليم' : 'Payout'}</th>
                    <th className="px-4 py-2 text-end font-semibold" />
                  </tr>
                </thead>
                <tbody>
                  {readyQueue.map((tr) => {
                    const dest = currById.get(tr.destinationCurrencyId);
                    const ageHrs = Math.floor(hoursSince(tr.updatedAt));
                    return (
                      <tr key={tr.id} onClick={() => onOpenTransfer(tr.id)} className="tm-table-row cursor-pointer">
                        <td className="tm-code whitespace-nowrap px-4 text-[12px] font-semibold" style={{ color: 'var(--brand-ink)' }}>
                          <div>{tr.transferNumber}</div>
                          {ageHrs >= 24 && (
                            <div className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--state-warning)' }}>
                              <Clock className="h-3 w-3" /> {ageHrs}h
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <div className="font-semibold">{resolveReceiver(tr)}</div>
                          <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{resolveSender(tr)}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 text-end">
                          <span className="tm-amount font-bold">
                            {formatMoney(tr.destinationAmount, dest?.code, dest?.decimalPlaces, balancesMasked)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 text-end">
                          <span className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: 'var(--brand-ink)' }}>
                            <span>{isAr ? 'تسليم' : 'Pay'}</span>
                            <ArrowLeft className="h-3.5 w-3.5" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Compact Recent Transfers directly under Ready Queue when short */}
          {transfers.length > 0 && (
            <div className="border-t" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="px-5 py-2.5 text-[12px] font-semibold" style={{ backgroundColor: 'var(--bg-surface-subtle)', color: 'var(--text-muted)' }}>
                {isAr ? 'أحدث الحوالات' : 'Recent'}
              </div>
              <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                {transfers.slice(0, 4).map((tr) => {
                  const meta = TRANSFER_STATUS_META[tr.statusCode ?? 'PENDING'] ?? TRANSFER_STATUS_META.PENDING;
                  const srcCurr = currById.get(tr.sourceCurrencyId);
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onOpenTransfer(tr.id)}
                      className="flex w-full items-center justify-between gap-3 px-5 py-2.5 text-start text-[13px] transition-colors hover:bg-[var(--bg-surface-hover)]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="tm-code shrink-0 text-[12px] font-semibold" style={{ color: 'var(--brand-ink)' }}>{tr.transferNumber}</span>
                        <span className="truncate text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                          {resolveSender(tr)} ← {resolveReceiver(tr)}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="tm-amount text-[12px] font-semibold">
                          {formatMoney(tr.sourceAmount, srcCurr?.code, srcCurr?.decimalPlaces, balancesMasked)}
                        </span>
                        <StatusBadge label={isAr ? meta.ar : meta.en} tone={meta.tone} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Quiet FX Rate Board */}
        <section className="tm-sheet h-fit overflow-hidden xl:col-span-4">
          <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="text-[14px] font-bold">{isAr ? 'أسعار الصرف' : 'FX Rates'}</h2>
            <button
              type="button"
              onClick={() => onNavigate('reference')}
              className="text-[12px] font-semibold hover:underline"
              style={{ color: 'var(--brand-ink)' }}
            >
              {isAr ? 'تعديل' : 'Edit'}
            </button>
          </div>
          {latestPairRates.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {isAr ? 'لا توجد أسعار مسجّلة' : 'No rates yet'}
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {latestPairRates.slice(0, 6).map((r) => {
                const from = currById.get(r.fromCurrencyId)?.code ?? `#${r.fromCurrencyId}`;
                const to = currById.get(r.toCurrencyId)?.code ?? `#${r.toCurrencyId}`;
                const stale = hoursSince(r.effectiveAt) >= 24;
                return (
                  <div key={r.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                    <span className="tm-code font-semibold">
                      1 {from} → {to}
                      {stale && <span className="ms-2 text-[11px]" style={{ color: 'var(--state-warning)' }}>+24h</span>}
                    </span>
                    <span className="tm-code font-semibold">
                      {Number(r.rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
