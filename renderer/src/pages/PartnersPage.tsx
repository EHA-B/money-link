import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PlusCircle, FileText, Percent, RotateCcw, ArrowLeftRight, Info,
  Search, Pencil, Ban, Download, ChevronLeft, ChevronRight
} from 'lucide-react';
import { Modal, SlideOver, StatusBadge, EmptyState, MetaLabel } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { exportRowsToCsv, formatDateTime, formatMoney, formatSignedMoney, PARTNER_TX_LABELS } from '../lib/format';
import type {
  AppLocale, CashboxDto, CurrencyDto, ExternalPartnerDto, FeeType, PartnerAccountDto,
  PartnerFeeRuleDto, PartnerStatementDto, PartnerTransactionType, PartnerType, TransferDto, UserDto
} from '../types/api';

const PAGE_SIZE = 20;

export function PartnersPage({
  locale,
  user,
  partners,
  currencies,
  cashboxes,
  transfers,
  balancesMasked,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  user: UserDto;
  partners: ExternalPartnerDto[];
  currencies: CurrencyDto[];
  cashboxes: CashboxDto[];
  transfers: TransferDto[];
  balancesMasked: boolean;
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const perms = useMemo(() => new Set(user.permissions ?? []), [user.permissions]);
  const isAdmin = user.roles.includes('ADMIN');
  const canManage = isAdmin || perms.has('PARTNER_MANAGE') || perms.has('SETTINGS_MANAGE');
  const canViewBalances = isAdmin || perms.has('PARTNER_BALANCE_VIEW');

  // Server-side list filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | PartnerType>('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [serverPartners, setServerPartners] = useState<ExternalPartnerDto[]>(partners);
  const [totalRows, setTotalRows] = useState(partners.length);
  const [totalPages, setTotalPages] = useState(1);

  const [balancesMap, setBalancesMap] = useState<Record<number, PartnerAccountDto[]>>({});
  const [feeRulesMap, setFeeRulesMap] = useState<Record<number, PartnerFeeRuleDto[]>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ExternalPartnerDto | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<ExternalPartnerDto | null>(null);

  const [openAccPartner, setOpenAccPartner] = useState<ExternalPartnerDto | null>(null);
  const [settleAcc, setSettleAcc] = useState<{ partner: ExternalPartnerDto; acc: PartnerAccountDto } | null>(null);

  const [statement, setStatement] = useState<PartnerStatementDto | null>(null);
  const [stmtAccId, setStmtAccId] = useState<number | null>(null);
  const [stmtFrom, setStmtFrom] = useState('');
  const [stmtTo, setStmtTo] = useState('');
  const [stmtPage, setStmtPage] = useState(1);

  const [feePartner, setFeePartner] = useState<ExternalPartnerDto | null>(null);
  const [feeIncludeInactive, setFeeIncludeInactive] = useState(false);
  const [reverseTxId, setReverseTxId] = useState<number | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Create/Edit Partner form state
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<PartnerType>('OFFICE');
  const [pPhone, setPPhone] = useState('');
  const [pCountry, setPCountry] = useState('');
  const [pCity, setPCity] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pNotes, setPNotes] = useState('');
  const [pActive, setPActive] = useState(true);

  const [accCurrId, setAccCurrId] = useState(String(currencies[0]?.id ?? ''));
  const [accOpening, setAccOpening] = useState('0');

  const [movType, setMovType] = useState<PartnerTransactionType>('RECEIVED_FROM_PARTNER');
  const [movDir, setMovDir] = useState<'IN' | 'OUT'>('IN');
  const [movAmount, setMovAmount] = useState('');
  const [movCashboxId, setMovCashboxId] = useState('');
  const [movTransferId, setMovTransferId] = useState('');
  const [movDesc, setMovDesc] = useState('');

  const [feeType, setFeeType] = useState<FeeType>('DELIVERY_COMMISSION');
  const [feeCalc, setFeeCalc] = useState<'PERCENTAGE' | 'FIXED'>('PERCENTAGE');
  const [feeVal, setFeeVal] = useState('');
  const [feeCurrId, setFeeCurrId] = useState(String(currencies[0]?.id ?? ''));
  const [feeMin, setFeeMin] = useState('');
  const [feeMax, setFeeMax] = useState('');

  const fetchPartners = useCallback(async () => {
    try {
      const res = await api.partners.list({
        ...(searchQuery.trim() ? { query: searchQuery.trim() } : {}),
        ...(typeFilter ? { partnerType: typeFilter } : {}),
        includeInactive,
        page,
        pageSize: PAGE_SIZE
      });
      setServerPartners(res.rows);
      setTotalRows(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }, [searchQuery, typeFilter, includeInactive, page, locale, onToast]);

  useEffect(() => {
    void fetchPartners();
  }, [fetchPartners, partners]);

  const loadPartnerExtras = useCallback(async (list: ExternalPartnerDto[], includeInactiveFees = feeIncludeInactive) => {
    const nextBal: Record<number, PartnerAccountDto[]> = {};
    const nextRules: Record<number, PartnerFeeRuleDto[]> = {};
    await Promise.all(
      list.map(async (p) => {
        try {
          const [b, r] = await Promise.all([
            canViewBalances ? api.partners.getBalances(p.id) : Promise.resolve([]),
            api.partners.listFeeRules(p.id, includeInactiveFees)
          ]);
          nextBal[p.id] = b;
          nextRules[p.id] = r;
        } catch {
          nextBal[p.id] = [];
          nextRules[p.id] = [];
        }
      })
    );
    setBalancesMap(nextBal);
    setFeeRulesMap(nextRules);
  }, [canViewBalances, feeIncludeInactive]);

  useEffect(() => {
    void loadPartnerExtras(serverPartners);
  }, [serverPartners, loadPartnerExtras]);

  async function openEditPartner(p: ExternalPartnerDto) {
    try {
      const fresh = await api.partners.getById(p.id);
      setEditTarget(fresh);
      setPName(fresh.name);
      setPType(fresh.partnerType);
      setPPhone(fresh.phone ?? '');
      setPCountry(fresh.country ?? '');
      setPCity(fresh.city ?? '');
      setPAddress(fresh.address ?? '');
      setPNotes(fresh.notes ?? '');
      setPActive(fresh.isActive);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreatePartner(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.partners.create({
        name: pName,
        partnerType: pType,
        phone: pPhone || undefined,
        country: pCountry || undefined,
        city: pCity || undefined,
        address: pAddress || undefined,
        notes: pNotes || undefined
      });
      await onRefreshAll();
      await fetchPartners();
      setCreateOpen(false);
      setPName(''); setPPhone(''); setPCountry(''); setPCity(''); setPAddress(''); setPNotes('');
      onToast('success', isAr ? 'تمت إضافة الشريك الخارجي بنجاح' : 'Partner created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleUpdatePartner(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    try {
      await api.partners.update({
        id: editTarget.id,
        name: pName.trim(),
        partnerType: pType,
        phone: pPhone.trim() || null,
        country: pCountry.trim() || null,
        city: pCity.trim() || null,
        address: pAddress.trim() || null,
        notes: pNotes.trim() || null,
        isActive: pActive
      });
      await onRefreshAll();
      await fetchPartners();
      setEditTarget(null);
      onToast('success', isAr ? 'تم تحديث بيانات الشريك' : 'Partner updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleConfirmDeactivate() {
    if (!deactivateTarget) return;
    try {
      await api.partners.deactivate(deactivateTarget.id);
      await onRefreshAll();
      await fetchPartners();
      setDeactivateTarget(null);
      onToast('info', isAr ? 'تم إيقاف الشريك' : 'Partner deactivated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleOpenAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!openAccPartner) return;
    try {
      await api.partners.openAccount({ partnerId: openAccPartner.id, currencyId: Number(accCurrId || currencies[0]?.id), openingBalance: accOpening || '0' });
      await loadPartnerExtras(serverPartners);
      setOpenAccPartner(null);
      setAccOpening('0');
      onToast('success', isAr ? 'تم فتح حساب العملة للشريك' : 'Currency account opened');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleSettle(e: React.FormEvent) {
    e.preventDefault();
    if (!settleAcc) return;
    try {
      await api.partners.recordMovement({
        partnerAccountId: settleAcc.acc.id,
        transactionType: movType,
        ...(movType === 'ADJUSTMENT' ? { direction: movDir } : {}),
        amount: movAmount,
        ...(movCashboxId ? { cashboxId: Number(movCashboxId) } : {}),
        ...(movTransferId ? { transferId: Number(movTransferId) } : {}),
        description: movDesc || undefined
      });
      await Promise.all([loadPartnerExtras(serverPartners), onRefreshAll()]);
      setSettleAcc(null);
      setMovAmount(''); setMovCashboxId(''); setMovTransferId(''); setMovDesc('');
      onToast('success', isAr ? 'تم قيد حركة التسوية بنجاح' : 'Settlement recorded');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function openPartnerStatement(accId: number, pageNum = 1, from = stmtFrom, to = stmtTo) {
    try {
      const res = await api.partners.getStatement(accId, {
        ...(from ? { fromDate: from } : {}),
        ...(to ? { toDate: to } : {}),
        page: pageNum,
        pageSize: PAGE_SIZE
      });
      setStmtAccId(accId);
      setStmtPage(pageNum);
      setStatement(res);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTxId || !statement) return;
    try {
      await api.partners.reverseMovement({ transactionId: reverseTxId, reason: reverseReason });
      await openPartnerStatement(statement.account.id, stmtPage);
      await Promise.all([loadPartnerExtras(serverPartners), onRefreshAll()]);
      setReverseTxId(null); setReverseReason('');
      onToast('info', isAr ? 'تم قيد حركة عكسية لحساب الشريك' : 'Partner entry reversed');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateFeeRule(e: React.FormEvent) {
    e.preventDefault();
    if (!feePartner) return;
    try {
      await api.partners.createFeeRule({
        partnerId: feePartner.id,
        feeType,
        calculationType: feeCalc,
        ...(feeCalc === 'PERCENTAGE' ? { percentage: feeVal } : { fixedAmount: feeVal }),
        currencyId: Number(feeCurrId || currencies[0]?.id),
        ...(feeMin ? { minAmount: feeMin } : {}),
        ...(feeMax ? { maxAmount: feeMax } : {})
      });
      await loadPartnerExtras(serverPartners, feeIncludeInactive);
      setFeeVal(''); setFeeMin(''); setFeeMax('');
      onToast('success', isAr ? 'تم حفظ قاعدة العمولة' : 'Fee rule saved');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleDeactivateFeeRule(id: number) {
    try {
      await api.partners.deactivateFeeRule(id);
      await loadPartnerExtras(serverPartners, feeIncludeInactive);
      onToast('info', isAr ? 'تم إيقاف قاعدة العمولة' : 'Fee rule deactivated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  const reversedIds = new Set(statement?.entries.filter((e) => e.reversedTransactionId).map((e) => e.reversedTransactionId) ?? []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">{isAr ? 'الشركاء' : 'Partners'}</h1>
        {canManage && (
          <button
            type="button"
            onClick={() => { setPName(''); setPType('OFFICE'); setPPhone(''); setPCountry(''); setPCity(''); setPAddress(''); setPNotes(''); setCreateOpen(true); }}
            className="tm-btn-primary flex items-center gap-1.5"
          >
            <PlusCircle className="h-4 w-4" /> {isAr ? 'شريك جديد' : 'New Partner'}
          </button>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="tm-sheet flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select className="tm-input text-[12px]" style={{ minHeight: '34px' }} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value as '' | PartnerType); setPage(1); }}>
            <option value="">{isAr ? 'كل الأنواع' : 'All Types'}</option>
            <option value="OFFICE">{isAr ? 'مكاتب صرافة' : 'Offices'}</option>
            <option value="AGENT">{isAr ? 'وكلاء' : 'Agents'}</option>
          </select>
          <label className="flex items-center gap-1.5 px-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            <input type="checkbox" checked={includeInactive} onChange={(e) => { setIncludeInactive(e.target.checked); setPage(1); }} />
            <span>{isAr ? 'إظهار الموقوفين' : 'Include inactive'}</span>
          </label>
        </div>
        <div className="relative min-w-[220px]">
          <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input className="tm-input w-full ps-9 text-[13px]" style={{ minHeight: '36px' }} placeholder={isAr ? 'بحث بالاسم أو المدينة...' : 'Search partner...'} value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }} />
        </div>
      </div>

      {serverPartners.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا يوجد شركاء مسجّلون' : 'No partners yet'}
          description={isAr ? 'أضف المكاتب والوكلاء الخارجيين لفتح حسابات عملات مستقلة.' : 'Add agents and partner offices to settle transfers.'}
          action={canManage ? <button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary">{isAr ? '+ إضافة شريك' : '+ Add Partner'}</button> : undefined}
        />
      ) : (
        <div className="space-y-5">
          {serverPartners.map((p) => {
            const accs = balancesMap[p.id] ?? [];
            const rules = feeRulesMap[p.id] ?? [];
            return (
              <section key={p.id} className="tm-sheet overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5" style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-subtle)' }}>
                  <div>
                    <div className="flex items-center gap-3">
                      <h2 className="text-[15px] font-bold">{p.name}</h2>
                      <MetaLabel label={p.partnerType === 'OFFICE' ? (isAr ? 'مكتب صرافة' : 'Exchange Office') : (isAr ? 'وكيل' : 'Agent')} />
                      {!p.isActive && <StatusBadge label={isAr ? 'موقوف' : 'Inactive'} tone="neutral" />}
                    </div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {[p.city, p.country, p.phone, p.address].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => { setFeePartner(p); void loadPartnerExtras(serverPartners, feeIncludeInactive); }} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]" style={{ minHeight: '34px' }}>
                      <Percent className="h-3.5 w-3.5" /> {isAr ? `العمولات (${rules.length})` : `Fees (${rules.length})`}
                    </button>
                    {canManage && (
                      <>
                        <button type="button" onClick={() => { setAccCurrId(String(currencies[0]?.id ?? '')); setOpenAccPartner(p); }} className="tm-btn-secondary text-[12px]" style={{ minHeight: '34px' }}>
                          {isAr ? '+ عملة' : '+ Account'}
                        </button>
                        <button type="button" onClick={() => void openEditPartner(p)} className="tm-btn-secondary flex h-[34px] w-[34px] items-center justify-center px-0" style={{ minHeight: '34px' }} title={isAr ? 'تعديل الشريك' : 'Edit partner'}>
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {p.isActive && (
                          <button type="button" onClick={() => setDeactivateTarget(p)} className="tm-btn-secondary flex h-[34px] w-[34px] items-center justify-center px-0" style={{ minHeight: '34px', color: 'var(--state-danger)' }} title={isAr ? 'إيقاف الشريك' : 'Deactivate partner'}>
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {!canViewBalances ? (
                  <div className="px-5 py-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {isAr ? 'يتطلب عرض أرصدة الشركاء صلاحية PARTNER_BALANCE_VIEW.' : 'Viewing partner balances requires PARTNER_BALANCE_VIEW.'}
                  </div>
                ) : accs.length === 0 ? (
                  <div className="px-5 py-5 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {isAr ? 'لا توجد حسابات عملات مفتوحة لهذا الشريك بعد' : 'No currency accounts opened yet'}
                  </div>
                ) : (
                  <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                    {accs.map((acc) => {
                      const val = Number(acc.currentBalance);
                      return (
                        <div key={acc.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                          <div className="flex items-center gap-4">
                            <span className="tm-code w-12 text-[13px] font-bold" style={{ color: 'var(--text-secondary)' }}>{acc.currencyCode}</span>
                            <span className="tm-amount text-[16px] font-bold">
                              {formatMoney(acc.currentBalance, acc.currencyCode, 2, balancesMasked)}
                            </span>
                            <StatusBadge
                              label={val >= 0 ? (isAr ? 'وارد' : 'IN') : (isAr ? 'صادر' : 'OUT')}
                              tone={val >= 0 ? 'info' : 'warning'}
                            />
                          </div>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => { setStmtFrom(''); setStmtTo(''); void openPartnerStatement(acc.id, 1, '', ''); }} className="tm-btn-secondary flex items-center gap-1 px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                              <FileText className="h-3.5 w-3.5" /> {isAr ? 'كشف حساب' : 'Statement'}
                            </button>
                            {canManage && (
                              <button type="button" onClick={() => setSettleAcc({ partner: p, acc })} className="tm-btn-secondary flex items-center gap-1 px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                                <ArrowLeftRight className="h-3.5 w-3.5" /> {isAr ? 'تسوية' : 'Settle'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
              <span>{isAr ? `صفحة ${page} من ${totalPages} (${totalRows} شريك)` : `Page ${page} of ${totalPages}`}</span>
              <div className="flex gap-1.5">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Partner Statement SlideOver */}
      <SlideOver
        open={Boolean(statement)}
        onClose={() => setStatement(null)}
        title={statement ? `${isAr ? 'كشف حساب الشريك' : 'Partner Statement'} (${statement.account.currencyCode})` : ''}
        subtitle={statement ? `${isAr ? 'الرصيد الحالي:' : 'Balance:'} ${formatMoney(statement.account.currentBalance, statement.account.currencyCode, 2, balancesMasked)}` : ''}
        width="max-w-3xl"
      >
        {statement && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <input type="date" className="tm-input tm-code text-[12px]" style={{ minHeight: '32px' }} value={stmtFrom} onChange={(e) => setStmtFrom(e.target.value)} />
                <span>→</span>
                <input type="date" className="tm-input tm-code text-[12px]" style={{ minHeight: '32px' }} value={stmtTo} onChange={(e) => setStmtTo(e.target.value)} />
                <button type="button" onClick={() => stmtAccId && void openPartnerStatement(stmtAccId, 1, stmtFrom, stmtTo)} className="tm-btn-secondary px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                  {isAr ? 'تصفية' : 'Filter'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => exportRowsToCsv(
                  `partner-account-${statement.account.id}-statement.csv`,
                  ['ID', 'Type', 'Direction', 'Amount', 'Running Balance', 'Description', 'Date'],
                  statement.entries.map((t) => [t.id, t.transactionType, t.direction, t.amount, t.runningBalance, t.description, t.createdAt])
                )}
                className="tm-btn-secondary flex items-center gap-1.5 text-[12px]"
                style={{ minHeight: '32px' }}
              >
                <Download className="h-3.5 w-3.5" /> {isAr ? 'تصدير CSV' : 'Export CSV'}
              </button>
            </div>

            {statement.openingBalanceBeforeFromDate !== undefined && (
              <div className="border px-3 py-2 text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
                {isAr ? 'الرصيد الافتتاحي قبل الفترة:' : 'Opening balance before range:'}{' '}
                <strong className="tm-amount">{formatMoney(statement.openingBalanceBeforeFromDate, statement.account.currencyCode, 2, balancesMasked)}</strong>
              </div>
            )}

            <div className="overflow-x-auto border" style={{ borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
              <table className="w-full text-start text-[12px]">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                    <th className="px-3 py-2 text-start">#</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'النوع والبيان' : 'Type & Note'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'الرصيد' : 'Balance'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'عكس' : 'Reverse'}</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.entries.map((tx) => {
                    const lbl = PARTNER_TX_LABELS[tx.transactionType];
                    const isTransferLinked = tx.transferId != null || tx.chargeId != null;
                    const canReverse =
                      canManage &&
                      tx.transactionType !== 'OPENING_BALANCE' &&
                      tx.transactionType !== 'REVERSAL' &&
                      !isTransferLinked &&
                      !reversedIds.has(tx.id);
                    return (
                      <tr key={tx.id} className="tm-table-row">
                        <td className="tm-code px-3">#{tx.id}</td>
                        <td className="px-3">
                          <div className="font-semibold">
                            {isAr ? lbl.ar : lbl.en}
                            {tx.linkedCashboxTransactionId && (
                              <span className="ms-1.5 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                                ({isAr ? 'تسوية نقدية' : 'Cash-linked'})
                              </span>
                            )}
                          </div>
                          <div style={{ color: 'var(--text-muted)' }}>{tx.description ?? '—'}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 text-end">
                          <span className="tm-code font-bold" style={{ color: tx.direction === 'IN' ? 'var(--state-success)' : 'var(--state-danger)' }}>
                            {formatSignedMoney(tx.amount, tx.direction, statement.account.currencyCode, 2, balancesMasked)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 text-end">
                          <span className="tm-amount font-semibold">{formatMoney(tx.runningBalance, statement.account.currencyCode, 2, balancesMasked)}</span>
                        </td>
                        <td className="whitespace-nowrap px-3" style={{ color: 'var(--text-muted)' }}>{formatDateTime(tx.createdAt, locale)}</td>
                        <td className="px-3 text-end">
                          {canReverse ? (
                            <button type="button" onClick={() => setReverseTxId(tx.id)} className="tm-btn-secondary inline-flex items-center gap-1 px-2 text-[12px]" style={{ minHeight: '28px' }}>
                              <RotateCcw className="h-3 w-3" /> {isAr ? 'عكس' : 'Reverse'}
                            </button>
                          ) : reversedIds.has(tx.id) ? (
                            <StatusBadge label={isAr ? 'معكوس' : 'Reversed'} tone="neutral" />
                          ) : isTransferLinked ? (
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'مرتبط بحوالة' : 'Linked'}</span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {(statement.totalPages ?? 1) > 1 && (
              <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
                <span>{isAr ? `صفحة ${statement.page ?? 1} من ${statement.totalPages}` : `Page ${statement.page ?? 1} of ${statement.totalPages}`}</span>
                <div className="flex gap-1.5">
                  <button type="button" disabled={(statement.page ?? 1) <= 1} onClick={() => stmtAccId && void openPartnerStatement(stmtAccId, (statement.page ?? 1) - 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button type="button" disabled={(statement.page ?? 1) >= (statement.totalPages ?? 1)} onClick={() => stmtAccId && void openPartnerStatement(stmtAccId, (statement.page ?? 1) + 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </SlideOver>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={isAr ? 'إضافة شريك أو مكتب خارجي' : 'New Partner'} maxWidth="max-w-md">
        <form onSubmit={handleCreatePartner} className="space-y-3">
          <input className="tm-input w-full" value={pName} onChange={(e) => setPName(e.target.value)} placeholder={isAr ? 'اسم الشريك أو المكتب *' : 'Partner name *'} required />
          <div className="grid grid-cols-2 gap-3">
            <select className="tm-input w-full" value={pType} onChange={(e) => setPType(e.target.value as PartnerType)}>
              <option value="OFFICE">{isAr ? 'مكتب صرافة' : 'Office'}</option>
              <option value="AGENT">{isAr ? 'وكيل' : 'Agent'}</option>
            </select>
            <input className="tm-input tm-code w-full" value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder={isAr ? 'الهاتف' : 'Phone'} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input className="tm-input w-full" value={pCountry} onChange={(e) => setPCountry(e.target.value)} placeholder={isAr ? 'الدولة' : 'Country'} />
            <input className="tm-input w-full" value={pCity} onChange={(e) => setPCity(e.target.value)} placeholder={isAr ? 'المدينة' : 'City'} />
          </div>
          <input className="tm-input w-full" value={pAddress} onChange={(e) => setPAddress(e.target.value)} placeholder={isAr ? 'العنوان' : 'Address'} />
          <input className="tm-input w-full" value={pNotes} onChange={(e) => setPNotes(e.target.value)} placeholder={isAr ? 'ملاحظات' : 'Notes'} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ الشريك' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title={isAr ? 'تعديل بيانات الشريك' : 'Edit Partner'} maxWidth="max-w-md">
        <form onSubmit={handleUpdatePartner} className="space-y-3">
          <input className="tm-input w-full" value={pName} onChange={(e) => setPName(e.target.value)} placeholder={isAr ? 'الاسم *' : 'Name *'} required />
          <div className="grid grid-cols-2 gap-3">
            <select className="tm-input w-full" value={pType} onChange={(e) => setPType(e.target.value as PartnerType)}>
              <option value="OFFICE">{isAr ? 'مكتب صرافة' : 'Office'}</option>
              <option value="AGENT">{isAr ? 'وكيل' : 'Agent'}</option>
            </select>
            <input className="tm-input tm-code w-full" value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder={isAr ? 'الهاتف' : 'Phone'} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input className="tm-input w-full" value={pCountry} onChange={(e) => setPCountry(e.target.value)} placeholder={isAr ? 'الدولة' : 'Country'} />
            <input className="tm-input w-full" value={pCity} onChange={(e) => setPCity(e.target.value)} placeholder={isAr ? 'المدينة' : 'City'} />
          </div>
          <input className="tm-input w-full" value={pAddress} onChange={(e) => setPAddress(e.target.value)} placeholder={isAr ? 'العنوان' : 'Address'} />
          <input className="tm-input w-full" value={pNotes} onChange={(e) => setPNotes(e.target.value)} placeholder={isAr ? 'ملاحظات' : 'Notes'} />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={pActive} onChange={(e) => setPActive(e.target.checked)} />
            <span>{isAr ? 'شريك نشط' : 'Active'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditTarget(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(deactivateTarget)} onClose={() => setDeactivateTarget(null)} title={isAr ? `إيقاف الشريك: ${deactivateTarget?.name ?? ''}` : 'Deactivate Partner'} tone="danger" maxWidth="max-w-md">
        <div className="space-y-4">
          <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            {isAr ? 'سيتم إيقاف الشريك مع الاحتفاظ بسجلاته وحساباته المالية.' : 'Partner will be deactivated while keeping all historical records.'}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setDeactivateTarget(null)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Keep Active'}</button>
            <button type="button" onClick={() => void handleConfirmDeactivate()} className="tm-btn-danger">{isAr ? 'تأكيد الإيقاف' : 'Deactivate'}</button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(openAccPartner)} onClose={() => setOpenAccPartner(null)} title={isAr ? `فتح حساب عملة — ${openAccPartner?.name}` : 'Open Currency Account'} maxWidth="max-w-md">
        <form onSubmit={handleOpenAccount} className="space-y-3">
          <select className="tm-input w-full" value={accCurrId} onChange={(e) => setAccCurrId(e.target.value)}>
            {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
          <input className="tm-input tm-code w-full" type="number" step="any" min="0" value={accOpening} onChange={(e) => setAccOpening(e.target.value)} placeholder={isAr ? 'الرصيد الافتتاحي' : 'Opening balance'} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpenAccPartner(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'فتح الحساب' : 'Open Account'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(settleAcc)} onClose={() => setSettleAcc(null)} title={settleAcc ? `${isAr ? 'تسوية مالية:' : 'Settlement:'} ${settleAcc.partner.name} (${settleAcc.acc.currencyCode})` : ''} maxWidth="max-w-md">
        {settleAcc && (
          <form onSubmit={handleSettle} className="space-y-3">
            <select className="tm-input w-full" value={movType} onChange={(e) => setMovType(e.target.value as PartnerTransactionType)}>
              <option value="RECEIVED_FROM_PARTNER">{isAr ? 'مقبوض من الشريك (IN)' : 'Received from Partner (IN)'}</option>
              <option value="SENT_TO_PARTNER">{isAr ? 'مدفوع / مرسل للشريك (OUT)' : 'Sent to Partner (OUT)'}</option>
              <option value="REVENUE">{isAr ? 'إيراد (IN)' : 'Revenue (IN)'}</option>
              <option value="EXPENSE">{isAr ? 'مصروف / عمولة (OUT)' : 'Expense (OUT)'}</option>
              <option value="ADJUSTMENT">{isAr ? 'تسوية رصيد' : 'Adjustment'}</option>
            </select>
            {movType === 'ADJUSTMENT' && (
              <select className="tm-input w-full" value={movDir} onChange={(e) => setMovDir(e.target.value as 'IN' | 'OUT')}>
                <option value="IN">IN (+)</option>
                <option value="OUT">OUT (−)</option>
              </select>
            )}
            <input className="tm-input tm-code w-full" type="number" step="any" min="0.01" value={movAmount} onChange={(e) => setMovAmount(e.target.value)} placeholder={isAr ? 'المبلغ *' : 'Amount *'} required />
            <select className="tm-input w-full" value={movCashboxId} onChange={(e) => setMovCashboxId(e.target.value)}>
              <option value="">{isAr ? '— قيد دفتري فقط بدون صندوق —' : '— Ledger only —'}</option>
              {cashboxes.filter((cb) => cb.isActive && cb.currencyId === settleAcc.acc.currencyId).map((cb) => (
                <option key={cb.id} value={cb.id}>{cb.name} ({formatMoney(cb.currentBalance, cb.currencyCode)})</option>
              ))}
            </select>
            <select className="tm-input w-full" value={movTransferId} onChange={(e) => setMovTransferId(e.target.value)}>
              <option value="">{isAr ? '— ربط بحوالة (اختياري) —' : '— Link Transfer (optional) —'}</option>
              {transfers.slice(0, 30).map((t) => (
                <option key={t.id} value={t.id}>{t.transferNumber}</option>
              ))}
            </select>
            <input className="tm-input w-full" value={movDesc} onChange={(e) => setMovDesc(e.target.value)} placeholder={isAr ? 'البيان' : 'Description'} />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSettleAcc(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="submit" className="tm-btn-primary">{isAr ? 'ترحيل التسوية' : 'Post Settlement'}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(feePartner)} onClose={() => setFeePartner(null)} title={feePartner ? `${isAr ? 'قواعد عمولات:' : 'Fee Rules:'} ${feePartner.name}` : ''} maxWidth="max-w-lg">
        {feePartner && (
          <div className="space-y-4">
            <label className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={feeIncludeInactive}
                onChange={(e) => {
                  const next = e.target.checked;
                  setFeeIncludeInactive(next);
                  void loadPartnerExtras(serverPartners, next);
                }}
              />
              <span>{isAr ? 'إظهار القواعد الموقوفة' : 'Include inactive rules'}</span>
            </label>
            <div className="divide-y border" style={{ borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
              {(feeRulesMap[feePartner.id] ?? []).map((r) => (
                <div key={r.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                  <div>
                    <strong className="tm-code">{r.calculationType === 'PERCENTAGE' ? `${r.percentage}%` : formatMoney(r.fixedAmount, currencies.find((c) => c.id === r.currencyId)?.code)}</strong>
                    <span className="ms-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>{r.feeType}</span>
                    {(r.minAmount || r.maxAmount) && (
                      <span className="ms-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        [{r.minAmount ?? '0'} – {r.maxAmount ?? '∞'}]
                      </span>
                    )}
                    {!r.isActive && <span className="ms-2"><StatusBadge label={isAr ? 'موقوفة' : 'Inactive'} tone="neutral" /></span>}
                  </div>
                  {canManage && r.isActive && (
                    <button
                      type="button"
                      onClick={() => void handleDeactivateFeeRule(r.id)}
                      className="text-[12px] font-semibold hover:underline"
                      style={{ color: 'var(--state-danger)' }}
                    >
                      {isAr ? 'إيقاف' : 'Deactivate'}
                    </button>
                  )}
                </div>
              ))}
              {(feeRulesMap[feePartner.id] ?? []).length === 0 && (
                <div className="px-4 py-4 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {isAr ? 'لا توجد قواعد عمولات مسجّلة' : 'No fee rules configured'}
                </div>
              )}
            </div>
            {canManage && (
              <form onSubmit={handleCreateFeeRule} className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="text-[12px] font-bold">{isAr ? 'إضافة قاعدة عمولة' : 'Add Fee Rule'}</div>
                <div className="grid grid-cols-2 gap-2">
                  <select className="tm-input text-[12px]" value={feeType} onChange={(e) => setFeeType(e.target.value as FeeType)}>
                    <option value="DELIVERY_COMMISSION">{isAr ? 'عمولة تسليم' : 'Delivery Commission'}</option>
                    <option value="OTHER">{isAr ? 'أخرى' : 'Other'}</option>
                  </select>
                  <select className="tm-input text-[12px]" value={feeCalc} onChange={(e) => setFeeCalc(e.target.value as 'PERCENTAGE' | 'FIXED')}>
                    <option value="PERCENTAGE">{isAr ? 'نسبة %' : 'Percentage %'}</option>
                    <option value="FIXED">{isAr ? 'ثابت' : 'Fixed'}</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input className="tm-input tm-code text-[12px]" type="number" step="any" min="0" placeholder={feeCalc === 'PERCENTAGE' ? '0.75' : '10.00'} value={feeVal} onChange={(e) => setFeeVal(e.target.value)} required />
                  <select className="tm-input text-[12px]" value={feeCurrId} onChange={(e) => setFeeCurrId(e.target.value)}>
                    {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                  </select>
                  <input className="tm-input tm-code text-[12px]" type="number" step="any" min="0" placeholder={isAr ? 'أدنى' : 'Min'} value={feeMin} onChange={(e) => setFeeMin(e.target.value)} />
                </div>
                <input className="tm-input tm-code w-full text-[12px]" type="number" step="any" min="0" placeholder={isAr ? 'الحد الأقصى للعمولة (اختياري)' : 'Max amount (optional)'} value={feeMax} onChange={(e) => setFeeMax(e.target.value)} />
                <button type="submit" className="tm-btn-primary w-full">{isAr ? 'حفظ القاعدة' : 'Add Rule'}</button>
              </form>
            )}
          </div>
        )}
      </Modal>

      <Modal open={Boolean(reverseTxId)} onClose={() => setReverseTxId(null)} title={isAr ? `عكس قيد الشريك #${reverseTxId}` : `Reverse Partner TX #${reverseTxId}`} tone="danger" maxWidth="max-w-md">
        <form onSubmit={handleReverse} className="space-y-3">
          <div className="flex items-start gap-2 border p-3 text-[12px] font-medium" style={{ backgroundColor: 'var(--state-info-bg)', borderColor: 'var(--state-info-border)', color: 'var(--state-info)', borderRadius: 'var(--radius-control)' }}>
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {isAr
                ? 'إذا كان هذا القيد مرتبطاً بتسوية نقدية مع صندوق، فسيعكس النظام الطرفين (الشريك والصندوق) تلقائياً وبشكل ذرّي.'
                : 'If this movement is linked to a cashbox settlement, both partner and cashbox legs are reversed atomically.'}
            </span>
          </div>
          <input className="tm-input w-full" minLength={3} placeholder={isAr ? 'سبب العكس الإلزامي (3 أحرف+) *' : 'Mandatory reason *'} value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" autoFocus onClick={() => setReverseTxId(null)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Keep Entry'}</button>
            <button type="submit" className="tm-btn-danger">{isAr ? 'تأكيد العكس' : 'Confirm Reversal'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
