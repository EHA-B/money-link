import React, { useState } from 'react';
import { Vault, PlusCircle, ArrowLeftRight, FileText, RotateCcw, ArrowDownLeft, ArrowUpRight, Download } from 'lucide-react';
import { Modal, SlideOver, StatusBadge, EmptyState } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { CASHBOX_TX_LABELS, exportRowsToCsv, formatDateTime, formatMoney, formatSignedMoney } from '../lib/format';
import type { AppLocale, CashboxDto, CashboxStatementDto, CurrencyDto } from '../types/api';

export function CashboxesPage({
  locale,
  cashboxes,
  currencies,
  balancesMasked,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  cashboxes: CashboxDto[];
  currencies: CurrencyDto[];
  balancesMasked: boolean;
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const currById = new Map(currencies.map((c) => [c.id, c]));

  const [createOpen, setCreateOpen] = useState(false);
  const [movementOpen, setMovementOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [statement, setStatement] = useState<CashboxStatementDto | null>(null);
  const [reverseTxId, setReverseTxId] = useState<number | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const [name, setName] = useState('');
  const [currencyId, setCurrencyId] = useState(String(currencies[0]?.id ?? ''));
  const [openingBalance, setOpeningBalance] = useState('0');

  const [movCashboxId, setMovCashboxId] = useState('');
  const [movType, setMovType] = useState<'REVENUE' | 'EXPENSE' | 'ADJUSTMENT'>('REVENUE');
  const [movDir, setMovDir] = useState<'IN' | 'OUT'>('IN');
  const [movAmount, setMovAmount] = useState('');
  const [movDesc, setMovDesc] = useState('');

  const [fromCbId, setFromCbId] = useState('');
  const [toCbId, setToCbId] = useState('');
  const [trAmount, setTrAmount] = useState('');
  const [trDesc, setTrDesc] = useState('');

  async function openStatement(id: number) {
    try {
      setStatement(await api.cashboxes.getStatement(id));
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.cashboxes.create({ name, currencyId: Number(currencyId || currencies[0]?.id), openingBalance: openingBalance || '0' });
      await onRefreshAll();
      setCreateOpen(false);
      setName(''); setOpeningBalance('0');
      onToast('success', isAr ? 'تم إنشاء الصندوق بنجاح' : 'Cashbox created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleMovement(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.cashboxes.recordMovement({
        cashboxId: Number(movCashboxId),
        transactionType: movType,
        ...(movType === 'ADJUSTMENT' ? { direction: movDir } : {}),
        amount: movAmount,
        description: movDesc || undefined
      });
      await onRefreshAll();
      if (statement && statement.cashbox.id === Number(movCashboxId)) await openStatement(statement.cashbox.id);
      setMovementOpen(false);
      setMovAmount(''); setMovDesc('');
      onToast('success', isAr ? 'تم ترحيل الحركة إلى دفتر الصندوق' : 'Cashbox entry posted');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleInternalTransfer(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.cashboxes.transfer({
        fromCashboxId: Number(fromCbId),
        toCashboxId: Number(toCbId),
        amount: trAmount,
        description: trDesc || undefined
      });
      await onRefreshAll();
      setTransferOpen(false);
      setTrAmount(''); setTrDesc('');
      onToast('success', isAr ? 'تم التحويل الداخلي بين الصندوقين' : 'Internal transfer completed');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTxId || !statement) return;
    try {
      await api.cashboxes.reverseMovement({ transactionId: reverseTxId, reason: reverseReason });
      await openStatement(statement.cashbox.id);
      await onRefreshAll();
      setReverseTxId(null); setReverseReason('');
      onToast('info', isAr ? 'تم قيد حركة عكسية موثّقة وتحديث الرصيد' : 'Reversal entry posted');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  const activeCashboxes = cashboxes.filter((c) => c.isActive);
  const selectedFromCb = activeCashboxes.find((c) => c.id === Number(fromCbId));
  const reversedIds = new Set(statement?.entries.filter((e) => e.reversedTransactionId).map((e) => e.reversedTransactionId) ?? []);
  const reverseTarget = statement?.entries.find((e) => e.id === reverseTxId) ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">{isAr ? 'الصناديق النقدية' : 'Cashboxes'}</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setTransferOpen(true)} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]">
            <ArrowLeftRight className="h-4 w-4" /> {isAr ? 'تحويل داخلي' : 'Transfer'}
          </button>
          <button type="button" onClick={() => { setMovCashboxId(String(activeCashboxes[0]?.id ?? '')); setMovementOpen(true); }} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]">
            <PlusCircle className="h-4 w-4" /> {isAr ? 'حركة مالية' : 'Move'}
          </button>
          <button type="button" onClick={() => { setCurrencyId(String(currencies[0]?.id ?? '')); setCreateOpen(true); }} className="tm-btn-primary flex items-center gap-1.5">
            <Vault className="h-4 w-4" /> {isAr ? 'صندوق جديد' : 'New Cashbox'}
          </button>
        </div>
      </div>

      {cashboxes.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا توجد صناديق نقدية' : 'No cashboxes yet'}
          description={isAr ? 'ابدأ بإنشاء صناديقك النقدية حسب العملات المتداولة في المكتب.' : 'Create one cashbox per operating currency.'}
          action={<button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary">{isAr ? '+ إنشاء صندوق' : '+ Create Cashbox'}</button>}
        />
      ) : (
        <div className="tm-sheet overflow-hidden">
          <table className="w-full text-start text-[13px]">
            <thead>
              <tr className="border-b text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الصندوق' : 'Cashbox'}</th>
                <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'العملة' : 'Currency'}</th>
                <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'الرصيد الحالي' : 'Balance'}</th>
                <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'إجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {cashboxes.map((cb) => {
                const curr = currById.get(cb.currencyId);
                const code = cb.currencyCode ?? curr?.code ?? '';
                return (
                  <tr key={cb.id} className="tm-table-row">
                    <td className="px-4 py-2.5">
                      <div className="font-bold">{cb.name}</div>
                      {!cb.isActive && (
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'موقوف' : 'Inactive'}</div>
                      )}
                    </td>
                    <td className="tm-code px-4 text-[12px]" style={{ color: 'var(--text-secondary)' }}>{code}</td>
                    <td className="px-4 text-end">
                      <div className="tm-amount text-[15px] font-bold">
                        {formatMoney(cb.currentBalance, code, curr?.decimalPlaces, balancesMasked)}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 text-end">
                      <div className="inline-flex gap-2">
                        <button type="button" onClick={() => void openStatement(cb.id)} className="tm-btn-secondary flex items-center gap-1 px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                          <FileText className="h-3.5 w-3.5" /> {isAr ? 'كشف' : 'Statement'}
                        </button>
                        <button type="button" onClick={() => { setMovCashboxId(String(cb.id)); setMovementOpen(true); }} className="tm-btn-secondary px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                          {isAr ? '+ حركة' : '+ Move'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Statement SlideOver */}
      <SlideOver
        open={Boolean(statement)}
        onClose={() => setStatement(null)}
        title={statement ? `${isAr ? 'كشف حساب:' : 'Statement:'} ${statement.cashbox.name}` : ''}
        subtitle={statement ? `${isAr ? 'الرصيد الحالي:' : 'Balance:'} ${formatMoney(statement.cashbox.currentBalance, statement.cashbox.currencyCode, 2, balancesMasked)}` : ''}
        width="max-w-3xl"
      >
        {statement && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => exportRowsToCsv(
                  `cashbox-${statement.cashbox.id}-statement.csv`,
                  ['ID', 'Type', 'Direction', 'Amount', 'Running Balance', 'Description', 'Date'],
                  statement.entries.map((t) => [t.id, t.transactionType, t.direction, t.amount, t.runningBalance, t.description, t.createdAt])
                )}
                className="tm-btn-secondary flex items-center gap-1.5 text-[12px]"
                style={{ minHeight: '34px' }}
              >
                <Download className="h-3.5 w-3.5" /> {isAr ? 'تصدير CSV' : 'Export CSV'}
              </button>
            </div>
            <div className="overflow-x-auto border" style={{ borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
              <table className="w-full text-start text-[12px]">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                    <th className="px-3 py-2 text-start">#</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'النوع والبيان' : 'Type & Note'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'الرصيد التراكمي' : 'Running Bal.'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'عكس' : 'Reverse'}</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.entries.map((tx) => {
                    const label = CASHBOX_TX_LABELS[tx.transactionType];
                    const canReverse = tx.transactionType !== 'OPENING_BALANCE' && tx.transactionType !== 'REVERSAL' && !reversedIds.has(tx.id);
                    return (
                      <tr key={tx.id} className="tm-table-row">
                        <td className="tm-code px-3">#{tx.id}</td>
                        <td className="px-3">
                          <div className="font-semibold">{isAr ? label.ar : label.en}</div>
                          <div style={{ color: 'var(--text-muted)' }}>{tx.description ?? '—'}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 text-end">
                          <span className="tm-code inline-flex items-center gap-1 font-bold" style={{ color: tx.direction === 'IN' ? 'var(--state-success)' : 'var(--state-danger)' }}>
                            {tx.direction === 'IN' ? <ArrowDownLeft className="h-3.5 w-3.5" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
                            {formatSignedMoney(tx.amount, tx.direction, statement.cashbox.currencyCode, 2, balancesMasked)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 text-end">
                          <span className="tm-amount font-semibold">{formatMoney(tx.runningBalance, statement.cashbox.currencyCode, 2, balancesMasked)}</span>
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
          </div>
        )}
      </SlideOver>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={isAr ? 'إنشاء صندوق نقدي جديد' : 'Create Cashbox'} maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-3">
          <input className="tm-input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder={isAr ? 'اسم الصندوق *' : 'Cashbox name *'} required />
          <select className="tm-input w-full" value={currencyId} onChange={(e) => setCurrencyId(e.target.value)} required>
            {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
          <input className="tm-input tm-code w-full" type="number" step="any" min="0" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} placeholder={isAr ? 'الرصيد الافتتاحي' : 'Opening balance'} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'إنشاء الصندوق' : 'Create'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={movementOpen} onClose={() => setMovementOpen(false)} title={isAr ? 'تسجيل حركة صندوق' : 'Record Cashbox Movement'} maxWidth="max-w-md">
        <form onSubmit={handleMovement} className="space-y-3">
          <select className="tm-input w-full" value={movCashboxId} onChange={(e) => setMovCashboxId(e.target.value)} required>
            {activeCashboxes.map((cb) => <option key={cb.id} value={cb.id}>{cb.name} ({formatMoney(cb.currentBalance, cb.currencyCode)})</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <select className="tm-input w-full" value={movType} onChange={(e) => setMovType(e.target.value as 'REVENUE' | 'EXPENSE' | 'ADJUSTMENT')}>
              <option value="REVENUE">{isAr ? 'إيراد (وارد +)' : 'Revenue (+IN)'}</option>
              <option value="EXPENSE">{isAr ? 'مصروف (صادر −)' : 'Expense (−OUT)'}</option>
              <option value="ADJUSTMENT">{isAr ? 'تسوية جرد' : 'Adjustment'}</option>
            </select>
            {movType === 'ADJUSTMENT' && (
              <select className="tm-input w-full" value={movDir} onChange={(e) => setMovDir(e.target.value as 'IN' | 'OUT')}>
                <option value="IN">{isAr ? 'إضافة (+IN)' : 'IN (+)'}</option>
                <option value="OUT">{isAr ? 'خصم (−OUT)' : 'OUT (−)'}</option>
              </select>
            )}
          </div>
          <input className="tm-input tm-code w-full" type="number" step="any" min="0.01" value={movAmount} onChange={(e) => setMovAmount(e.target.value)} placeholder={isAr ? 'المبلغ *' : 'Amount *'} required />
          <input className="tm-input w-full" value={movDesc} onChange={(e) => setMovDesc(e.target.value)} placeholder={isAr ? 'البيان *' : 'Description *'} required />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMovementOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'ترحيل القيد' : 'Post Entry'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title={isAr ? 'تحويل داخلي بين الصناديق (نفس العملة)' : 'Internal Same-Currency Transfer'} maxWidth="max-w-md">
        <form onSubmit={handleInternalTransfer} className="space-y-3">
          <select className="tm-input w-full" value={fromCbId} onChange={(e) => { setFromCbId(e.target.value); setToCbId(''); }} required>
            <option value="">{isAr ? '— من صندوق —' : '— From Cashbox —'}</option>
            {activeCashboxes.map((cb) => <option key={cb.id} value={cb.id}>{cb.name} ({formatMoney(cb.currentBalance, cb.currencyCode)})</option>)}
          </select>
          <select className="tm-input w-full" value={toCbId} onChange={(e) => setToCbId(e.target.value)} required>
            <option value="">{isAr ? '— إلى صندوق (مطابق للعملة) —' : '— To Cashbox —'}</option>
            {activeCashboxes.filter((cb) => selectedFromCb && cb.id !== selectedFromCb.id && cb.currencyId === selectedFromCb.currencyId).map((cb) => (
              <option key={cb.id} value={cb.id}>{cb.name} ({formatMoney(cb.currentBalance, cb.currencyCode)})</option>
            ))}
          </select>
          <input className="tm-input tm-code w-full" type="number" step="any" min="0.01" value={trAmount} onChange={(e) => setTrAmount(e.target.value)} placeholder={isAr ? 'المبلغ *' : 'Amount *'} required />
          <input className="tm-input w-full" value={trDesc} onChange={(e) => setTrDesc(e.target.value)} placeholder={isAr ? 'ملاحظات' : 'Notes'} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTransferOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'تنفيذ التحويل' : 'Transfer'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(reverseTxId)} onClose={() => setReverseTxId(null)} title={isAr ? `قيد عكسي للحركة #${reverseTxId}` : `Reverse TX #${reverseTxId}`} tone="danger" maxWidth="max-w-md">
        <form onSubmit={handleReverse} className="space-y-3">
          {reverseTarget && statement && (
            <div className="border p-3 text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
              <div>{isAr ? 'المبلغ الأصلي:' : 'Original:'} <strong className="tm-code">{formatSignedMoney(reverseTarget.amount, reverseTarget.direction, statement.cashbox.currencyCode)}</strong></div>
              <div>{isAr ? 'الرصيد المتوقع بعد العكس:' : 'Projected Balance:'} <strong className="tm-amount">{formatMoney(Number(statement.cashbox.currentBalance) + (reverseTarget.direction === 'IN' ? -Number(reverseTarget.amount) : Number(reverseTarget.amount)), statement.cashbox.currencyCode)}</strong></div>
            </div>
          )}
          <div className="border p-3 text-[12px]" style={{ backgroundColor: 'var(--state-warning-bg)', borderColor: 'var(--state-warning-border)', color: 'var(--state-warning)', borderRadius: 'var(--radius-control)' }}>
            {isAr
              ? 'تنبيه مهم: في الباك إند الحالي، عكس طرف واحد من تحويل داخلي بين صندوقين لا يعكس الطرف المقابل تلقائياً.'
              : 'Warning: Reversing one leg of an internal cashbox transfer does not auto-reverse its paired leg in current backend.'}
          </div>
          <input className="tm-input w-full" minLength={3} placeholder={isAr ? 'سبب العكس الإلزامي (3 أحرف+) *' : 'Mandatory reason *'} value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" autoFocus onClick={() => setReverseTxId(null)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Keep Entry'}</button>
            <button type="submit" className="tm-btn-danger">{isAr ? 'تأكيد القيد العكسي' : 'Confirm Reversal'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
