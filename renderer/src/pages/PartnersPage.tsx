import React, { useEffect, useState } from 'react';
import { PlusCircle, FileText, Percent, RotateCcw, ArrowLeftRight, AlertTriangle } from 'lucide-react';
import { Modal, SlideOver, StatusBadge, EmptyState, MetaLabel } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { formatDateTime, formatMoney, formatSignedMoney, PARTNER_TX_LABELS } from '../lib/format';
import type {
  AppLocale, CashboxDto, CurrencyDto, ExternalPartnerDto, PartnerAccountDto,
  PartnerFeeRuleDto, PartnerStatementDto, PartnerTransactionType
} from '../types/api';

export function PartnersPage({
  locale,
  partners,
  currencies,
  cashboxes,
  balancesMasked,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  partners: ExternalPartnerDto[];
  currencies: CurrencyDto[];
  cashboxes: CashboxDto[];
  balancesMasked: boolean;
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const [balancesMap, setBalancesMap] = useState<Record<number, PartnerAccountDto[]>>({});
  const [feeRulesMap, setFeeRulesMap] = useState<Record<number, PartnerFeeRuleDto[]>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [openAccPartner, setOpenAccPartner] = useState<ExternalPartnerDto | null>(null);
  const [settleAcc, setSettleAcc] = useState<{ partner: ExternalPartnerDto; acc: PartnerAccountDto } | null>(null);
  const [statement, setStatement] = useState<PartnerStatementDto | null>(null);
  const [feePartner, setFeePartner] = useState<ExternalPartnerDto | null>(null);
  const [reverseTxId, setReverseTxId] = useState<number | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<'OFFICE' | 'AGENT'>('OFFICE');
  const [pPhone, setPPhone] = useState('');
  const [pCountry, setPCountry] = useState('');
  const [pCity, setPCity] = useState('');

  const [accCurrId, setAccCurrId] = useState(String(currencies[0]?.id ?? ''));
  const [accOpening, setAccOpening] = useState('0');

  const [movType, setMovType] = useState<PartnerTransactionType>('RECEIVED_FROM_PARTNER');
  const [movDir, setMovDir] = useState<'IN' | 'OUT'>('IN');
  const [movAmount, setMovAmount] = useState('');
  const [movCashboxId, setMovCashboxId] = useState('');
  const [movDesc, setMovDesc] = useState('');

  const [feeCalc, setFeeCalc] = useState<'PERCENTAGE' | 'FIXED'>('PERCENTAGE');
  const [feeVal, setFeeVal] = useState('');
  const [feeCurrId, setFeeCurrId] = useState(String(currencies[0]?.id ?? ''));

  async function loadPartnerExtras() {
    const nextBal: Record<number, PartnerAccountDto[]> = {};
    const nextRules: Record<number, PartnerFeeRuleDto[]> = {};
    await Promise.all(
      partners.map(async (p) => {
        try {
          const [b, r] = await Promise.all([api.partners.getBalances(p.id), api.partners.listFeeRules(p.id)]);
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
  }

  useEffect(() => {
    void loadPartnerExtras();
  }, [partners]);

  async function handleCreatePartner(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.partners.create({ name: pName, partnerType: pType, phone: pPhone || undefined, country: pCountry || undefined, city: pCity || undefined });
      await onRefreshAll();
      setCreateOpen(false);
      setPName(''); setPPhone(''); setPCountry(''); setPCity('');
      onToast('success', isAr ? 'تمت إضافة الشريك الخارجي بنجاح' : 'Partner created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleOpenAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!openAccPartner) return;
    try {
      await api.partners.openAccount({ partnerId: openAccPartner.id, currencyId: Number(accCurrId || currencies[0]?.id), openingBalance: accOpening || '0' });
      await loadPartnerExtras();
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
        description: movDesc || undefined
      });
      await Promise.all([loadPartnerExtras(), onRefreshAll()]);
      setSettleAcc(null);
      setMovAmount(''); setMovCashboxId(''); setMovDesc('');
      onToast('success', isAr ? 'تم قيد حركة التسوية بنجاح' : 'Settlement recorded');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function openPartnerStatement(accId: number) {
    try {
      setStatement(await api.partners.getStatement(accId));
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTxId || !statement) return;
    try {
      await api.partners.reverseMovement({ transactionId: reverseTxId, reason: reverseReason });
      await openPartnerStatement(statement.account.id);
      await loadPartnerExtras();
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
        feeType: 'DELIVERY_COMMISSION',
        calculationType: feeCalc,
        ...(feeCalc === 'PERCENTAGE' ? { percentage: feeVal } : { fixedAmount: feeVal }),
        currencyId: Number(feeCurrId || currencies[0]?.id)
      });
      await loadPartnerExtras();
      setFeeVal('');
      onToast('success', isAr ? 'تم حفظ قاعدة العمولة' : 'Fee rule saved');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  // FIX (psy-5): track already-reversed TX IDs so UI locks out duplicate reversal attempts!
  const reversedIds = new Set(statement?.entries.filter((e) => e.reversedTransactionId).map((e) => e.reversedTransactionId) ?? []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">{isAr ? 'الشركاء' : 'Partners'}</h1>
        <button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary flex items-center gap-1.5">
          <PlusCircle className="h-4 w-4" /> {isAr ? 'شريك جديد' : 'New Partner'}
        </button>
      </div>

      {partners.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا يوجد شركاء مسجّلون' : 'No partners yet'}
          description={isAr ? 'أضف المكاتب والوكلاء الخارجيين لفتح حسابات عملات مستقلة.' : 'Add agents and partner offices to settle transfers.'}
          action={<button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary">{isAr ? '+ إضافة شريك' : '+ Add Partner'}</button>}
        />
      ) : (
        <div className="space-y-5">
          {partners.map((p) => {
            const accs = balancesMap[p.id] ?? [];
            const rules = feeRulesMap[p.id] ?? [];
            return (
              <section key={p.id} className="tm-sheet overflow-hidden">
                {/* Partner Header Band (Zero nested cards!) */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5" style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-subtle)' }}>
                  <div>
                    <div className="flex items-center gap-3">
                      <h2 className="text-[15px] font-bold">{p.name}</h2>
                      <MetaLabel label={p.partnerType === 'OFFICE' ? (isAr ? 'مكتب صرافة' : 'Exchange Office') : (isAr ? 'وكيل' : 'Agent')} />
                    </div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {[p.city, p.country, p.phone].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setFeePartner(p)} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]" style={{ minHeight: '34px' }}>
                      <Percent className="h-3.5 w-3.5" /> {isAr ? `العمولات (${rules.length})` : `Fees (${rules.length})`}
                    </button>
                    <button type="button" onClick={() => { setAccCurrId(String(currencies[0]?.id ?? '')); setOpenAccPartner(p); }} className="tm-btn-secondary text-[12px]" style={{ minHeight: '34px' }}>
                      {isAr ? '+ عملة' : '+ Account'}
                    </button>
                  </div>
                </div>

                {/* Hairline Rows for Isolated Currency Accounts */}
                {accs.length === 0 ? (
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
                            {/* Explicit Arabic Accounting Direction (comp-3 / anti-ambiguity!) */}
                            <StatusBadge
                              label={val >= 0 ? (isAr ? 'وارد' : 'IN') : (isAr ? 'صادر' : 'OUT')}
                              tone={val >= 0 ? 'info' : 'warning'}
                            />
                          </div>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => void openPartnerStatement(acc.id)} className="tm-btn-secondary flex items-center gap-1 px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                              <FileText className="h-3.5 w-3.5" /> {isAr ? 'كشف حساب' : 'Statement'}
                            </button>
                            <button type="button" onClick={() => setSettleAcc({ partner: p, acc })} className="tm-btn-secondary flex items-center gap-1 px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                              <ArrowLeftRight className="h-3.5 w-3.5" /> {isAr ? 'تسوية' : 'Settle'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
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
                  const canReverse = tx.transactionType !== 'OPENING_BALANCE' && tx.transactionType !== 'REVERSAL' && !reversedIds.has(tx.id);
                  return (
                    <tr key={tx.id} className="tm-table-row">
                      <td className="tm-code px-3">#{tx.id}</td>
                      <td className="px-3">
                        <div className="font-semibold">{isAr ? lbl.ar : lbl.en}</div>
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
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SlideOver>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={isAr ? 'إضافة شريك أو مكتب خارجي' : 'New Partner'} maxWidth="max-w-md">
        <form onSubmit={handleCreatePartner} className="space-y-3">
          <input className="tm-input w-full" value={pName} onChange={(e) => setPName(e.target.value)} placeholder={isAr ? 'اسم الشريك أو المكتب *' : 'Partner name *'} required />
          <div className="grid grid-cols-2 gap-3">
            <select className="tm-input w-full" value={pType} onChange={(e) => setPType(e.target.value as 'OFFICE' | 'AGENT')}>
              <option value="OFFICE">{isAr ? 'مكتب صرافة' : 'Office'}</option>
              <option value="AGENT">{isAr ? 'وكيل' : 'Agent'}</option>
            </select>
            <input className="tm-input tm-code w-full" value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder={isAr ? 'الهاتف' : 'Phone'} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input className="tm-input w-full" value={pCountry} onChange={(e) => setPCountry(e.target.value)} placeholder={isAr ? 'الدولة' : 'Country'} />
            <input className="tm-input w-full" value={pCity} onChange={(e) => setPCity(e.target.value)} placeholder={isAr ? 'المدينة' : 'City'} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ الشريك' : 'Save'}</button>
          </div>
        </form>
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
            <div className="divide-y border" style={{ borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
              {(feeRulesMap[feePartner.id] ?? []).map((r) => (
                <div key={r.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                  <div>
                    <strong className="tm-code">{r.calculationType === 'PERCENTAGE' ? `${r.percentage}%` : formatMoney(r.fixedAmount, currencies.find((c) => c.id === r.currencyId)?.code)}</strong>
                    <span className="ms-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>{r.feeType}</span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.partners.deactivateFeeRule(r.id);
                      await loadPartnerExtras();
                      onToast('info', isAr ? 'تم إيقاف قاعدة العمولة' : 'Fee rule deactivated');
                    }}
                    className="text-[12px] font-semibold hover:underline"
                    style={{ color: 'var(--state-danger)' }}
                  >
                    {isAr ? 'إيقاف' : 'Deactivate'}
                  </button>
                </div>
              ))}
              {(feeRulesMap[feePartner.id] ?? []).length === 0 && (
                <div className="px-4 py-4 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {isAr ? 'لا توجد قواعد عمولات مسجّلة' : 'No fee rules configured'}
                </div>
              )}
            </div>
            <form onSubmit={handleCreateFeeRule} className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="text-[12px] font-bold">{isAr ? 'إضافة قاعدة عمولة' : 'Add Fee Rule'}</div>
              <div className="grid grid-cols-3 gap-2">
                <select className="tm-input text-[12px]" value={feeCalc} onChange={(e) => setFeeCalc(e.target.value as 'PERCENTAGE' | 'FIXED')}>
                  <option value="PERCENTAGE">{isAr ? 'نسبة %' : 'Percentage %'}</option>
                  <option value="FIXED">{isAr ? 'ثابت' : 'Fixed'}</option>
                </select>
                <input className="tm-input tm-code text-[12px]" type="number" step="any" min="0" placeholder={feeCalc === 'PERCENTAGE' ? '0.75' : '10.00'} value={feeVal} onChange={(e) => setFeeVal(e.target.value)} required />
                <select className="tm-input text-[12px]" value={feeCurrId} onChange={(e) => setFeeCurrId(e.target.value)}>
                  {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                </select>
              </div>
              <button type="submit" className="tm-btn-primary w-full">{isAr ? 'حفظ القاعدة' : 'Add Rule'}</button>
            </form>
          </div>
        )}
      </Modal>

      {/* Honest Cross-Ledger Warning on Partner Reversal (beaudit-8 P0-1!) */}
      <Modal open={Boolean(reverseTxId)} onClose={() => setReverseTxId(null)} title={isAr ? `عكس قيد الشريك #${reverseTxId}` : `Reverse Partner TX #${reverseTxId}`} tone="danger" maxWidth="max-w-md">
        <form onSubmit={handleReverse} className="space-y-3">
          <div className="flex items-start gap-2 border p-3 text-[12px] font-medium" style={{ backgroundColor: 'var(--state-warning-bg)', borderColor: 'var(--state-warning-border)', color: 'var(--state-warning)', borderRadius: 'var(--radius-control)' }}>
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {isAr
                ? 'تحذير محاسبي حرج: في الباك إند الحالي، عكس حركة شريك لا يعكس الحركة المقابلة في الصندوق النقدي تلقائياً! تحقّق من كشف الصندوق واعكسها يدوياً إن كانت تسوية نقدية.'
                : 'Critical warning: Reversing a partner movement does NOT auto-reverse any paired cashbox settlement in current backend. Check the cashbox statement manually.'}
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
