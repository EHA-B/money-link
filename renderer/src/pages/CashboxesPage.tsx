import React, { useMemo, useState } from 'react';
import {
  Vault, PlusCircle, ArrowLeftRight, FileText, RotateCcw, ArrowDownLeft, ArrowUpRight,
  Download, Pencil, Ban, RefreshCw, ChevronLeft, ChevronRight
} from 'lucide-react';
import { Modal, SlideOver, StatusBadge, EmptyState } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { CASHBOX_TX_LABELS, exportRowsToCsv, formatDateTime, formatMoney, formatSignedMoney } from '../lib/format';
import type { AppLocale, CashboxDto, CashboxStatementDto, CurrencyDto, UserDto } from '../types/api';

const STMT_PAGE_SIZE = 25;

export function CashboxesPage({
  locale,
  user,
  cashboxes,
  currencies,
  balancesMasked,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  user: UserDto;
  cashboxes: CashboxDto[];
  currencies: CurrencyDto[];
  balancesMasked: boolean;
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const perms = useMemo(() => new Set(user.permissions ?? []), [user.permissions]);
  const isAdmin = user.roles.includes('ADMIN');
  const canManage = isAdmin || perms.has('SETTINGS_MANAGE');
  const canTransact = isAdmin || perms.has('CASHBOX_TRANSACTION_CREATE') || perms.has('EXPENSE_CREATE') || perms.has('REVENUE_CREATE');

  const currById = new Map(currencies.map((c) => [c.id, c]));

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<CashboxDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [deactivateTarget, setDeactivateTarget] = useState<CashboxDto | null>(null);
  const [liveBalances, setLiveBalances] = useState<Record<number, CashboxDto>>({});

  const [movementOpen, setMovementOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [statement, setStatement] = useState<CashboxStatementDto | null>(null);
  const [stmtCashboxId, setStmtCashboxId] = useState<number | null>(null);
  const [stmtFrom, setStmtFrom] = useState('');
  const [stmtTo, setStmtTo] = useState('');
  const [stmtPage, setStmtPage] = useState(1);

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

  async function refreshSingleBalance(id: number) {
    try {
      const fresh = await api.cashboxes.getBalance(id);
      setLiveBalances((prev) => ({ ...prev, [id]: fresh }));
      onToast('info', isAr ? `تم تحديث رصيد ${fresh.name}` : `Balance refreshed for ${fresh.name}`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function openStatement(id: number, page = 1, from = stmtFrom, to = stmtTo) {
    try {
      const [freshStmt, freshBal] = await Promise.all([
        api.cashboxes.getStatement(id, {
          ...(from ? { fromDate: from } : {}),
          ...(to ? { toDate: to } : {}),
          page,
          pageSize: STMT_PAGE_SIZE
        }),
        api.cashboxes.getBalance(id).catch(() => null)
      ]);
      setStmtCashboxId(id);
      setStmtPage(page);
      setStatement(freshStmt);
      if (freshBal) setLiveBalances((prev) => ({ ...prev, [id]: freshBal }));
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

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    try {
      const updated = await api.cashboxes.update({ id: editTarget.id, name: editName.trim(), isActive: editActive });
      setLiveBalances((prev) => ({ ...prev, [updated.id]: updated }));
      await onRefreshAll();
      setEditTarget(null);
      onToast('success', isAr ? 'تم تحديث بيانات الصندوق' : 'Cashbox updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleConfirmDeactivate() {
    if (!deactivateTarget) return;
    try {
      const updated = await api.cashboxes.deactivate(deactivateTarget.id);
      setLiveBalances((prev) => ({ ...prev, [updated.id]: updated }));
      await onRefreshAll();
      setDeactivateTarget(null);
      onToast('info', isAr ? 'تم إيقاف الصندوق بنجاح' : 'Cashbox deactivated');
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
      if (statement && statement.cashbox.id === Number(movCashboxId)) {
        await openStatement(statement.cashbox.id, stmtPage);
      }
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
      await openStatement(statement.cashbox.id, stmtPage);
      await onRefreshAll();
      setReverseTxId(null); setReverseReason('');
      onToast('info', isAr ? 'تم قيد حركة عكسية موثّقة وتحديث الرصيد' : 'Reversal entry posted');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  const displayCashboxes = cashboxes.map((cb) => liveBalances[cb.id] ?? cb);
  const activeCashboxes = displayCashboxes.filter((c) => c.isActive);
  const selectedFromCb = activeCashboxes.find((c) => c.id === Number(fromCbId));
  const reversedIds = new Set(statement?.entries.filter((e) => e.reversedTransactionId).map((e) => e.reversedTransactionId) ?? []);
  const reverseTarget = statement?.entries.find((e) => e.id === reverseTxId) ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">{isAr ? 'الصناديق النقدية' : 'Cashboxes'}</h1>
        <div className="flex flex-wrap gap-2">
          {canTransact && (
            <>
              <button type="button" onClick={() => setTransferOpen(true)} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]">
                <ArrowLeftRight className="h-4 w-4" /> {isAr ? 'تحويل داخلي' : 'Transfer'}
              </button>
              <button type="button" onClick={() => { setMovCashboxId(String(activeCashboxes[0]?.id ?? '')); setMovementOpen(true); }} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]">
                <PlusCircle className="h-4 w-4" /> {isAr ? 'حركة مالية' : 'Move'}
              </button>
            </>
          )}
          {canManage && (
            <button type="button" onClick={() => { setCurrencyId(String(currencies[0]?.id ?? '')); setCreateOpen(true); }} className="tm-btn-primary flex items-center gap-1.5">
              <Vault className="h-4 w-4" /> {isAr ? 'صندوق جديد' : 'New Cashbox'}
            </button>
          )}
        </div>
      </div>

      {displayCashboxes.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا توجد صناديق نقدية' : 'No cashboxes yet'}
          description={isAr ? 'ابدأ بإنشاء صناديقك النقدية حسب العملات المتداولة في المكتب.' : 'Create one cashbox per operating currency.'}
          action={canManage ? <button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary">{isAr ? '+ إنشاء صندوق' : '+ Create Cashbox'}</button> : undefined}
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
              {displayCashboxes.map((cb) => {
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
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void refreshSingleBalance(cb.id)}
                          className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0"
                          style={{ minHeight: '32px' }}
                          title={isAr ? 'تحديث الرصيد' : 'Refresh balance'}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => { setStmtFrom(''); setStmtTo(''); void openStatement(cb.id, 1, '', ''); }} className="tm-btn-secondary flex items-center gap-1 px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                          <FileText className="h-3.5 w-3.5" /> {isAr ? 'كشف' : 'Statement'}
                        </button>
                        {canTransact && cb.isActive && (
                          <button type="button" onClick={() => { setMovCashboxId(String(cb.id)); setMovementOpen(true); }} className="tm-btn-secondary px-2.5 text-[12px]" style={{ minHeight: '32px' }}>
                            {isAr ? '+ حركة' : '+ Move'}
                          </button>
                        )}
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => { setEditTarget(cb); setEditName(cb.name); setEditActive(cb.isActive); }}
                              className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0"
                              style={{ minHeight: '32px' }}
                              title={isAr ? 'تعديل الصندوق' : 'Edit cashbox'}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {cb.isActive && (
                              <button
                                type="button"
                                onClick={() => setDeactivateTarget(cb)}
                                className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0"
                                style={{ minHeight: '32px', color: 'var(--state-danger)' }}
                                title={isAr ? 'إيقاف الصندوق' : 'Deactivate cashbox'}
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <input type="date" className="tm-input tm-code text-[12px]" style={{ minHeight: '32px' }} value={stmtFrom} onChange={(e) => setStmtFrom(e.target.value)} />
                <span>→</span>
                <input type="date" className="tm-input tm-code text-[12px]" style={{ minHeight: '32px' }} value={stmtTo} onChange={(e) => setStmtTo(e.target.value)} />
                <button
                  type="button"
                  onClick={() => stmtCashboxId && void openStatement(stmtCashboxId, 1, stmtFrom, stmtTo)}
                  className="tm-btn-secondary px-2.5 text-[12px]"
                  style={{ minHeight: '32px' }}
                >
                  {isAr ? 'تصفية' : 'Filter'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => exportRowsToCsv(
                  `cashbox-${statement.cashbox.id}-statement.csv`,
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
                <strong className="tm-amount">{formatMoney(statement.openingBalanceBeforeFromDate, statement.cashbox.currencyCode, 2, balancesMasked)}</strong>
              </div>
            )}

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
                    const isLinked = tx.transferId != null || tx.chargeId != null || tx.partnerId != null;
                    const canReverse =
                      canTransact &&
                      tx.transactionType !== 'OPENING_BALANCE' &&
                      tx.transactionType !== 'REVERSAL' &&
                      !isLinked &&
                      !reversedIds.has(tx.id);
                    return (
                      <tr key={tx.id} className="tm-table-row">
                        <td className="tm-code px-3">#{tx.id}</td>
                        <td className="px-3">
                          <div className="font-semibold">
                            {isAr ? label.ar : label.en}
                            {tx.transferGroupId && (
                              <span className="ms-1.5 text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                                ({isAr ? 'تحويل داخلي' : 'Internal'})
                              </span>
                            )}
                          </div>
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
                          ) : isLinked ? (
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'مرتبط بمستند' : 'Linked'}</span>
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
                <span>{isAr ? `صفحة ${statement.page ?? 1} من ${statement.totalPages} (${statement.total ?? 0} قيد)` : `Page ${statement.page ?? 1} of ${statement.totalPages}`}</span>
                <div className="flex gap-1.5">
                  <button type="button" disabled={(statement.page ?? 1) <= 1} onClick={() => stmtCashboxId && void openStatement(stmtCashboxId, (statement.page ?? 1) - 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button type="button" disabled={(statement.page ?? 1) >= (statement.totalPages ?? 1)} onClick={() => stmtCashboxId && void openStatement(stmtCashboxId, (statement.page ?? 1) + 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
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

      <Modal open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title={isAr ? 'تعديل الصندوق' : 'Edit Cashbox'} maxWidth="max-w-md">
        <form onSubmit={handleUpdate} className="space-y-3">
          <input className="tm-input w-full" value={editName} onChange={(e) => setEditName(e.target.value)} placeholder={isAr ? 'اسم الصندوق *' : 'Cashbox name *'} required />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} />
            <span>{isAr ? 'صندوق نشط' : 'Active'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditTarget(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(deactivateTarget)} onClose={() => setDeactivateTarget(null)} title={isAr ? `إيقاف الصندوق: ${deactivateTarget?.name ?? ''}` : 'Deactivate Cashbox'} tone="danger" maxWidth="max-w-md">
        <div className="space-y-4">
          <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            {isAr
              ? 'لن يسمح النظام بتسجيل حركات جديدة على الصندوق الموقوف، مع الاحتفاظ بكامل سجل قيوده.'
              : 'New movements will be blocked on this cashbox while preserving its full ledger history.'}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setDeactivateTarget(null)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Keep Active'}</button>
            <button type="button" onClick={() => void handleConfirmDeactivate()} className="tm-btn-danger">{isAr ? 'تأكيد الإيقاف' : 'Deactivate'}</button>
          </div>
        </div>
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
          <div className="border p-3 text-[12px]" style={{ backgroundColor: 'var(--state-info-bg)', borderColor: 'var(--state-info-border)', color: 'var(--state-info)', borderRadius: 'var(--radius-control)' }}>
            {isAr
              ? 'ملاحظة: إذا كانت الحركة جزءاً من تحويل داخلي بين صندوقين، فسيعكس النظام الطرفين تلقائياً وبشكل ذرّي.'
              : 'Note: If this entry is part of an internal cashbox transfer, both legs are reversed atomically.'}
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
