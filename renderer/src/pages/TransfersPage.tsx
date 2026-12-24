import React, { useEffect, useMemo, useState } from 'react';
import {
  PlusCircle, Search, Printer, CheckCircle2, Ban, UserPlus, Download, Copy, ShieldAlert, Clock
} from 'lucide-react';
import { Modal, SlideOver, StatusBadge, EmptyState } from '../components/ui';
import { BrandLogo } from '../components/BrandLogo';
import { ReceiptVerifyStamp } from '../components/ReceiptVerifyStamp';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import {
  chunkIdentifier, exportRowsToCsv, FEE_PAID_BY_LABELS, formatArabicMagnitudeEcho,
  formatDateTime, formatMoney, hoursSince, maskNationalId, TRANSFER_STATUS_META
} from '../lib/format';
import type {
  AppLocale, CashboxDto, CurrencyDto, CustomerDto, ExternalPartnerDto, FeePaidBy,
  FinancialCategoryDto, TransferDetailDto, TransferDto
} from '../types/api';

export function TransfersPage({
  locale,
  transfers,
  currencies,
  customers,
  partners,
  cashboxes,
  categories,
  balancesMasked,
  selectedTransferId,
  openCreateSignal,
  onClearSelectedTransfer,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  transfers: TransferDto[];
  currencies: CurrencyDto[];
  customers: CustomerDto[];
  partners: ExternalPartnerDto[];
  cashboxes: CashboxDto[];
  categories: FinancialCategoryDto[];
  balancesMasked: boolean;
  selectedTransferId: number | null;
  openCreateSignal: number;
  onClearSelectedTransfer: () => void;
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [detail, setDetail] = useState<TransferDetailDto | null>(null);
  const [revealId, setRevealId] = useState(false);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [quickCustOpen, setQuickCustOpen] = useState(false);

  // Create Transfer state (Bidirectional FX + Honest Rate Lookup + CFPB Waterfall)
  const [transferType, setTransferType] = useState<'LOCAL' | 'EXTERNAL'>('EXTERNAL');
  const [senderKind, setSenderKind] = useState<'CUSTOMER' | 'PARTNER'>('CUSTOMER');
  const [senderCustomerId, setSenderCustomerId] = useState('');
  const [senderPartnerId, setSenderPartnerId] = useState('');
  const [onBehalfCustomerId, setOnBehalfCustomerId] = useState('');
  const [receiverCustomerId, setReceiverCustomerId] = useState('');
  const [sourceCurrencyId, setSourceCurrencyId] = useState('');
  const [destCurrencyId, setDestCurrencyId] = useState('');
  const [sourceAmount, setSourceAmount] = useState('');
  const [targetDestAmount, setTargetDestAmount] = useState('');
  const [calcDriver, setCalcDriver] = useState<'SOURCE' | 'DEST'>('SOURCE');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [rateAgeHours, setRateAgeHours] = useState<number | null>(null);
  const [rateMissing, setRateMissing] = useState(false);
  const [feeAmount, setFeeAmount] = useState('0');
  const [cashboxId, setCashboxId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Quick inline customer
  const [qcName, setQcName] = useState('');
  const [qcPhone, setQcPhone] = useState('');
  const [qcNationalId, setQcNationalId] = useState('');

  // Deliver Transfer state (Active KYC Verification — NO blind auto-trust!)
  const [delReceiverId, setDelReceiverId] = useState('');
  const [delPartnerId, setDelPartnerId] = useState('');
  const [delCashboxId, setDelCashboxId] = useState('');
  const [delFee, setDelFee] = useState('0');
  const [delFeePaidBy, setDelFeePaidBy] = useState<FeePaidBy>('PARTNER');
  const [deductFeeFromReceiver, setDeductFeeFromReceiver] = useState(false);
  const [delVerifiedName, setDelVerifiedName] = useState('');
  const [delVerifiedPhone, setDelVerifiedPhone] = useState('');
  const [delVerifiedNationalId, setDelVerifiedNationalId] = useState('');
  const [kycConfirmed, setKycConfirmed] = useState(false);
  const [delNotes, setDelNotes] = useState('');

  // Cancel & Charge
  const [cancelReason, setCancelReason] = useState('');
  const [chgCategoryId, setChgCategoryId] = useState('');
  const [chgAmount, setChgAmount] = useState('');
  const [chgCurrencyId, setChgCurrencyId] = useState('');
  const [chgCashboxId, setChgCashboxId] = useState('');
  const [chgDesc, setChgDesc] = useState('');

  const currById = useMemo(() => new Map(currencies.map((c) => [c.id, c])), [currencies]);
  const custById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);

  const matchingSourceCashboxes = useMemo(
    () => cashboxes.filter((cb) => cb.isActive && cb.currencyId === Number(sourceCurrencyId)),
    [cashboxes, sourceCurrencyId]
  );

  useEffect(() => {
    if (currencies.length > 0 && !sourceCurrencyId) {
      setSourceCurrencyId(String(currencies[0].id));
      setDestCurrencyId(String(currencies[0].id));
    }
  }, [currencies, sourceCurrencyId]);

  // Auto-select sole matching cashbox when exactly 1 exists (TapTap Send ergonomics)
  useEffect(() => {
    if (matchingSourceCashboxes.length === 1 && !cashboxId) {
      setCashboxId(String(matchingSourceCashboxes[0].id));
    }
  }, [matchingSourceCashboxes, cashboxId]);

  useEffect(() => {
    if (openCreateSignal > 0) setCreateOpen(true);
  }, [openCreateSignal]);

  useEffect(() => {
    if (selectedTransferId) void loadTransferDetail(selectedTransferId);
  }, [selectedTransferId]);

  // Safe FX rate lookup: RESET rate on lookup miss (fixes stale-rate Poka-Yoke defect!)
  useEffect(() => {
    const s = Number(sourceCurrencyId);
    const d = Number(destCurrencyId);
    if (!s || !d) return;
    if (s === d) {
      setExchangeRate('1');
      setRateAgeHours(0);
      setRateMissing(false);
      return;
    }
    let cancelled = false;
    api.reference
      .getLatestExchangeRate({ fromCurrencyId: s, toCurrencyId: d })
      .then((r) => {
        if (cancelled) return;
        setExchangeRate(String(Number(r.rate)));
        setRateAgeHours(hoursSince(r.effectiveAt));
        setRateMissing(false);
      })
      .catch(() => {
        if (cancelled) return;
        setExchangeRate('');
        setRateAgeHours(null);
        setRateMissing(true);
      });
    return () => { cancelled = true; };
  }, [sourceCurrencyId, destCurrencyId]);

  // Keep bidirectional amounts synchronized
  const srcCurr = currById.get(Number(sourceCurrencyId));
  const destCurr = currById.get(Number(destCurrencyId));
  const rateNum = Number(exchangeRate || 0);
  const srcNum = calcDriver === 'SOURCE'
    ? Number(sourceAmount || 0)
    : (rateNum > 0 ? Number(targetDestAmount || 0) / rateNum : 0);
  const destNum = calcDriver === 'DEST'
    ? Number(targetDestAmount || 0)
    : (rateNum > 0 ? Number(sourceAmount || 0) * rateNum : 0);
  const feeNum = Number(feeAmount || 0);
  const totalCollected = srcNum + feeNum;

  const selectedSourceCb = matchingSourceCashboxes.find((c) => c.id === Number(cashboxId));
  const projectedSourceCbBalance = selectedSourceCb ? Number(selectedSourceCb.currentBalance) + srcNum : null;

  async function loadTransferDetail(id: number) {
    try {
      setDetail(await api.transfers.getById(id));
      setRevealId(false);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  const resolvedName = (tr: TransferDto, role: 'sender' | 'receiver') => {
    if (role === 'sender') {
      if (tr.senderCustomerId) return custById.get(tr.senderCustomerId)?.fullName ?? `#${tr.senderCustomerId}`;
      if (tr.senderPartnerId) return partnerById.get(tr.senderPartnerId)?.name ?? `#${tr.senderPartnerId}`;
      return '—';
    }
    return tr.receiverCustomerId ? (custById.get(tr.receiverCustomerId)?.fullName ?? `#${tr.receiverCustomerId}`) : '—';
  };

  const filteredTransfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transfers.filter((t) => {
      if (statusFilter && t.statusCode !== statusFilter) return false;
      if (!q) return true;
      return (
        t.transferNumber.toLowerCase().includes(q) ||
        resolvedName(t, 'sender').toLowerCase().includes(q) ||
        resolvedName(t, 'receiver').toLowerCase().includes(q)
      );
    });
  }, [transfers, statusFilter, searchQuery, custById, partnerById]);

  function handleExportCsv() {
    exportRowsToCsv(
      `teacher-money-transfers-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Reference', 'Type', 'Sender', 'Receiver', 'Source Amount', 'Source Currency', 'FX Rate', 'Dest Amount', 'Dest Currency', 'Fee', 'Status', 'Created'],
      filteredTransfers.map((tr) => [
        tr.transferNumber,
        tr.transferType,
        resolvedName(tr, 'sender'),
        resolvedName(tr, 'receiver'),
        tr.sourceAmount,
        currById.get(tr.sourceCurrencyId)?.code ?? '',
        tr.exchangeRate,
        tr.destinationAmount,
        currById.get(tr.destinationCurrencyId)?.code ?? '',
        tr.feeAmount,
        tr.statusCode ?? '',
        tr.createdAt
      ])
    );
    onToast('info', isAr ? 'تم تصدير جدول الحوالات بصيغة CSV (متوافق مع Excel)' : 'Exported transfers CSV');
  }

  async function handleQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await api.customers.create({
        fullName: qcName,
        phone: qcPhone || undefined,
        nationalId: qcNationalId || undefined
      });
      await onRefreshAll();
      if (senderKind === 'CUSTOMER' && !senderCustomerId) setSenderCustomerId(String(created.id));
      else setReceiverCustomerId(String(created.id));
      setQcName(''); setQcPhone(''); setQcNationalId('');
      setQuickCustOpen(false);
      onToast('success', isAr ? `تم حفظ العميل: ${created.fullName}` : `Customer added: ${created.fullName}`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!srcNum || srcNum <= 0) {
      onToast('error', isAr ? 'أدخل مبلغ إرسال صالحاً أكبر من الصفر.' : 'Enter a valid positive amount.');
      return;
    }
    if (sourceCurrencyId !== destCurrencyId && (!exchangeRate || Number(exchangeRate) <= 0)) {
      onToast('error', isAr ? 'أدخل سعر الصرف لهذا الزوج من العملات.' : 'Enter a valid exchange rate.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await api.transfers.create({
        transferType,
        ...(senderKind === 'CUSTOMER'
          ? { senderCustomerId: Number(senderCustomerId) }
          : { senderPartnerId: Number(senderPartnerId), ...(onBehalfCustomerId ? { onBehalfOfCustomerId: Number(onBehalfCustomerId) } : {}) }),
        ...(receiverCustomerId ? { receiverCustomerId: Number(receiverCustomerId) } : {}),
        sourceCurrencyId: Number(sourceCurrencyId),
        destinationCurrencyId: Number(destCurrencyId),
        sourceAmount: srcNum.toFixed(srcCurr?.decimalPlaces ?? 2),
        ...(Number(sourceCurrencyId) !== Number(destCurrencyId) ? { exchangeRate } : {}),
        feeAmount: feeAmount || '0',
        ...(cashboxId ? { cashboxId: Number(cashboxId) } : {}),
        notes: notes || undefined
      });
      await onRefreshAll();
      setCreateOpen(false);
      setSourceAmount(''); setTargetDestAmount(''); setFeeAmount('0'); setNotes('');
      setDetail(created);
      onToast('success', isAr ? `تم تسجيل الحوالة ${created.transfer.transferNumber}` : `Transfer ${created.transfer.transferNumber} created`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransition(targetStatusCode: 'PROCESSING' | 'READY') {
    if (!detail) return;
    try {
      const updated = await api.transfers.transitionStatus({ transferId: detail.transfer.id, targetStatusCode });
      setDetail(updated);
      await onRefreshAll();
      onToast('success', isAr ? `تم تحديث الحالة إلى ${TRANSFER_STATUS_META[targetStatusCode].ar}` : `Status updated to ${targetStatusCode}`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  function openDeliveryModal() {
    if (!detail) return;
    setDelReceiverId(detail.transfer.receiverCustomerId ? String(detail.transfer.receiverCustomerId) : '');
    setDelPartnerId('');
    const destCbs = cashboxes.filter((cb) => cb.isActive && cb.currencyId === detail.transfer.destinationCurrencyId);
    setDelCashboxId(destCbs.length === 1 ? String(destCbs[0].id) : '');
    setDelFee('0');
    setDelFeePaidBy('PARTNER');
    setDeductFeeFromReceiver(false);
    // Active KYC: do NOT prefill verified National ID blindly — cashier must verify physically!
    setDelVerifiedName('');
    setDelVerifiedPhone('');
    setDelVerifiedNationalId('');
    setKycConfirmed(false);
    setDelNotes('');
    setDeliverOpen(true);
  }

  async function handleDeliver(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !kycConfirmed) return;
    setSubmitting(true);
    try {
      const df = Number(delFee || 0);
      const destAmt = Number(detail.transfer.destinationAmount);
      const deliveredAmt =
        delFeePaidBy === 'RECEIVER' && deductFeeFromReceiver && df > 0
          ? String(Math.max(0, destAmt - df))
          : detail.transfer.destinationAmount;

      const updated = await api.transfers.deliver({
        transferId: detail.transfer.id,
        receiverCustomerId: Number(delReceiverId),
        ...(delPartnerId ? { deliveryPartnerId: Number(delPartnerId) } : {}),
        deliveryFee: delFee || '0',
        ...(df > 0 ? { deliveryFeeCurrencyId: detail.transfer.destinationCurrencyId } : {}),
        feePaidBy: delFeePaidBy,
        amountDelivered: deliveredAmt,
        ...(delCashboxId ? { cashboxId: Number(delCashboxId) } : {}),
        verifiedName: delVerifiedName || undefined,
        verifiedPhone: delVerifiedPhone || undefined,
        verifiedNationalId: delVerifiedNationalId || undefined,
        notes: delNotes || undefined
      });
      setDetail(updated);
      setDeliverOpen(false);
      await onRefreshAll();
      onToast('success', isAr ? 'تم تسليم الحوالة وتوثيق التحقق من الهوية' : 'Transfer delivered and verified');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      const updated = await api.transfers.cancel({ transferId: detail.transfer.id, reason: cancelReason });
      setDetail(updated);
      setCancelOpen(false);
      setCancelReason('');
      await onRefreshAll();
      onToast('info', isAr ? 'تم إلغاء الحوالة وإنشاء القيود العكسية الموثّقة' : 'Transfer cancelled with reversals');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddCharge(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    const cat = categories.find((c) => c.id === Number(chgCategoryId));
    if (!cat) return;
    setSubmitting(true);
    try {
      await api.transfers.addCharge({
        transferId: detail.transfer.id,
        categoryId: cat.id,
        chargeType: cat.categoryType,
        amount: chgAmount,
        currencyId: Number(chgCurrencyId || detail.transfer.sourceCurrencyId),
        ...(chgCashboxId ? { cashboxId: Number(chgCashboxId) } : {}),
        description: chgDesc || undefined
      });
      await loadTransferDetail(detail.transfer.id);
      await onRefreshAll();
      setChargeOpen(false);
      setChgAmount(''); setChgDesc('');
      onToast('success', isAr ? 'تم تسجيل البند المالي على الحوالة' : 'Charge posted');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyWhatsApp() {
    if (!detail) return;
    const tr = detail.transfer;
    const sCurr = currById.get(tr.sourceCurrencyId)?.code ?? '';
    const dCurr = currById.get(tr.destinationCurrencyId)?.code ?? '';
    const msg = [
      `تيتشر موني — إشعار حوالة`,
      `رقم الحوالة: ${tr.transferNumber}`,
      `الحالة: ${TRANSFER_STATUS_META[tr.statusCode ?? 'PENDING']?.ar ?? tr.statusCode}`,
      `المرسل: ${resolvedName(tr, 'sender')}`,
      `المستلم: ${resolvedName(tr, 'receiver')}`,
      `المبلغ المرسل: ${formatMoney(tr.sourceAmount, sCurr)}`,
      `صافي التسليم: ${formatMoney(tr.destinationAmount, dCurr)}`,
      `يُرجى إحضار الهوية الرسمية عند الاستلام.`
    ].join('\n');
    await navigator.clipboard.writeText(msg).catch(() => {});
    onToast('success', isAr ? 'تم نسخ ملخص الحوالة العربي للمشاركة عبر واتساب' : 'Arabic receipt summary copied');
  }

  const destCashboxesForDetail = detail
    ? cashboxes.filter((cb) => cb.isActive && cb.currencyId === detail.transfer.destinationCurrencyId)
    : [];
  const delSelectedCb = destCashboxesForDetail.find((c) => c.id === Number(delCashboxId));
  const delNetPayout = detail
    ? delFeePaidBy === 'RECEIVER' && deductFeeFromReceiver
      ? Math.max(0, Number(detail.transfer.destinationAmount) - Number(delFee || 0))
      : Number(detail.transfer.destinationAmount)
    : 0;
  const delOverdraft = delSelectedCb ? Number(delSelectedCb.currentBalance) < delNetPayout : false;

  const progressSteps = ['PENDING', 'PROCESSING', 'READY', 'DELIVERED'];
  const currentStepIdx = detail ? progressSteps.indexOf(detail.transfer.statusCode ?? '') : -1;

  return (
    <div className="space-y-5">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">{isAr ? 'الحوالات' : 'Transfers'}</h1>
        <div className="flex gap-2">
          <button type="button" onClick={handleExportCsv} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]">
            <Download className="h-4 w-4" />
            <span>{isAr ? 'تصدير' : 'CSV'}</span>
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary flex items-center gap-1.5">
            <PlusCircle className="h-4 w-4" />
            <span>{isAr ? 'حوالة جديدة' : 'New Transfer'}</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="tm-sheet flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { code: '', label: isAr ? `الكل (${transfers.length})` : `All (${transfers.length})` },
            { code: 'PENDING', label: isAr ? 'قيد الانتظار' : 'Pending' },
            { code: 'PROCESSING', label: isAr ? 'قيد المعالجة' : 'Processing' },
            { code: 'READY', label: isAr ? 'جاهز للتسليم' : 'Ready' },
            { code: 'DELIVERED', label: isAr ? 'تم التسليم' : 'Delivered' },
            { code: 'CANCELLED', label: isAr ? 'ملغاة' : 'Cancelled' },
            { code: 'RETURNED', label: isAr ? 'مرتجعة' : 'Returned' }
          ].map((tab) => {
            const active = statusFilter === tab.code;
            return (
              <button
                key={tab.code}
                type="button"
                onClick={() => setStatusFilter(tab.code)}
                className="min-h-[34px] border px-3 text-[12px] font-semibold transition-colors"
                style={{
                  borderRadius: 'var(--radius-control)',
                  backgroundColor: active ? 'var(--brand-fill)' : 'var(--bg-surface)',
                  borderColor: active ? 'var(--brand-fill)' : 'var(--border-hairline)',
                  color: active ? 'var(--brand-fill-fg)' : 'var(--text-secondary)'
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input
            id="transfers-search"
            name="transfers-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isAr ? 'رقم الحوالة أو الاسم...' : 'Ref # or name...'}
            className="tm-input w-full ps-9 text-[13px]"
            style={{ minHeight: '36px' }}
          />
        </div>
      </div>

      {/* Main Hairline Data Table */}
      <div className="tm-sheet overflow-hidden">
        {filteredTransfers.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title={isAr ? 'لا توجد حوالات مطابقة' : 'No matching transfers'}
              description={isAr ? 'عدّل شروط التصفية أو أنشئ حوالة جديدة.' : 'Adjust filters or create a new transfer.'}
              action={<button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary">{isAr ? 'حوالة جديدة' : 'New Transfer'}</button>}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-[13px]">
              <thead className="sticky top-0 z-10">
                <tr className="border-b text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'رقم الحوالة' : 'Reference'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'المستلم / المرسل' : 'Parties'}</th>
                  <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'المبلغ المرسل' : 'Sent'}</th>
                  <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'صافي التسليم' : 'Payout'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الحالة' : 'Status'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'التاريخ' : 'Date'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransfers.map((tr) => {
                  const meta = TRANSFER_STATUS_META[tr.statusCode ?? 'PENDING'] ?? TRANSFER_STATUS_META.PENDING;
                  const sCurr = currById.get(tr.sourceCurrencyId);
                  const dCurr = currById.get(tr.destinationCurrencyId);
                  return (
                    <tr
                      key={tr.id}
                      onClick={() => void loadTransferDetail(tr.id)}
                      className="tm-table-row cursor-pointer"
                    >
                      <td className="whitespace-nowrap px-4">
                        <div className="tm-code text-[12px] font-semibold" style={{ color: 'var(--brand-ink)' }}>{tr.transferNumber}</div>
                        {tr.transferType === 'LOCAL' && (
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'محلي' : 'Local'}</div>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <div className="font-semibold">{resolvedName(tr, 'receiver')}</div>
                        <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{resolvedName(tr, 'sender')}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 text-end">
                        <span className="tm-amount font-medium">
                          {formatMoney(tr.sourceAmount, sCurr?.code, sCurr?.decimalPlaces, balancesMasked)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 text-end">
                        <span className="tm-amount font-bold">
                          {formatMoney(tr.destinationAmount, dCurr?.code, dCurr?.decimalPlaces, balancesMasked)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4">
                        <StatusBadge label={isAr ? meta.ar : meta.en} tone={meta.tone} />
                      </td>
                      <td className="whitespace-nowrap px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        {formatDateTime(tr.createdAt, locale)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Transfer Modal — 3-Chunk Teller POS + Bidirectional FX + CFPB Waterfall */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={isAr ? 'حوالة جديدة' : 'New Transfer'}
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleCreateTransfer} className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            {/* Chunk 1: Parties & Routing */}
            <div className="space-y-3 border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="text-[12px] font-bold" style={{ color: 'var(--text-muted)' }}>
                {isAr ? '1. مسار الحوالة والأطراف' : '1. Routing & Parties'}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid grid-cols-2 border p-0.5" style={{ borderColor: 'var(--border-control)', borderRadius: 'var(--radius-control)' }}>
                  {(['EXTERNAL', 'LOCAL'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTransferType(t)}
                      className="min-h-[34px] text-[12px] font-semibold"
                      style={{
                        borderRadius: '2px',
                        backgroundColor: transferType === t ? 'var(--brand-fill)' : 'transparent',
                        color: transferType === t ? 'var(--brand-fill-fg)' : 'var(--text-secondary)'
                      }}
                    >
                      {t === 'EXTERNAL' ? (isAr ? 'خارجية' : 'External') : (isAr ? 'محلية' : 'Local')}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 border p-0.5" style={{ borderColor: 'var(--border-control)', borderRadius: 'var(--radius-control)' }}>
                  {(['CUSTOMER', 'PARTNER'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSenderKind(k)}
                      className="min-h-[34px] text-[12px] font-semibold"
                      style={{
                        borderRadius: '2px',
                        backgroundColor: senderKind === k ? 'var(--brand-fill)' : 'transparent',
                        color: senderKind === k ? 'var(--brand-fill-fg)' : 'var(--text-secondary)'
                      }}
                    >
                      {k === 'CUSTOMER' ? (isAr ? 'مرسل عميل' : 'Customer') : (isAr ? 'مرسل شريك' : 'Partner')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {senderKind === 'CUSTOMER' ? (
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-[12px] font-semibold">{isAr ? 'العميل المرسل *' : 'Sender Customer *'}</label>
                      <button type="button" onClick={() => setQuickCustOpen((v) => !v)} className="flex items-center gap-1 text-[12px] font-semibold hover:underline" style={{ color: 'var(--brand-ink)' }}>
                        <UserPlus className="h-3 w-3" /> {isAr ? 'جديد' : 'Quick Add'}
                      </button>
                    </div>
                    <select className="tm-input w-full" value={senderCustomerId} onChange={(e) => setSenderCustomerId(e.target.value)} required>
                      <option value="">{isAr ? '— اختر العميل —' : '— Select —'}</option>
                      {customers.filter((c) => c.isActive).map((c) => (
                        <option key={c.id} value={c.id}>{c.fullName} {c.phone ? `· ${c.phone}` : ''}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'الشريك / المكتب المرسل *' : 'Sender Partner *'}</label>
                    <select className="tm-input w-full" value={senderPartnerId} onChange={(e) => setSenderPartnerId(e.target.value)} required>
                      <option value="">{isAr ? '— اختر الشريك —' : '— Select —'}</option>
                      {partners.filter((p) => p.isActive).map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.city ?? p.country ?? p.partnerType})</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'المستلم (موصى به)' : 'Receiver Customer'}</label>
                  <select className="tm-input w-full" value={receiverCustomerId} onChange={(e) => setReceiverCustomerId(e.target.value)}>
                    <option value="">{isAr ? '— اختر المستلم —' : '— Select —'}</option>
                    {customers.filter((c) => c.isActive).map((c) => (
                      <option key={c.id} value={c.id}>{c.fullName} {c.phone ? `· ${c.phone}` : ''}</option>
                    ))}
                  </select>
                </div>
              </div>

              {senderKind === 'PARTNER' && (
                <div>
                  <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'نيابةً عن العميل (اختياري)' : 'On Behalf Of (Optional)'}</label>
                  <select className="tm-input w-full" value={onBehalfCustomerId} onChange={(e) => setOnBehalfCustomerId(e.target.value)}>
                    <option value="">{isAr ? '— بدون —' : '— None —'}</option>
                    {customers.filter((c) => c.isActive).map((c) => (
                      <option key={c.id} value={c.id}>{c.fullName}</option>
                    ))}
                  </select>
                </div>
              )}

              {quickCustOpen && (
                <div className="space-y-2 border p-3" style={{ backgroundColor: 'var(--brand-soft)', borderColor: 'var(--brand-soft-border)', borderRadius: 'var(--radius-control)' }}>
                  <div className="text-[12px] font-bold" style={{ color: 'var(--brand-ink)' }}>{isAr ? 'إضافة عميل سريع' : 'Quick Add Customer'}</div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input className="tm-input text-[12px]" placeholder={isAr ? 'الاسم الكامل *' : 'Full Name *'} value={qcName} onChange={(e) => setQcName(e.target.value)} />
                    <input className="tm-input tm-code text-[12px]" placeholder={isAr ? 'الهاتف' : 'Phone'} value={qcPhone} onChange={(e) => setQcPhone(e.target.value)} />
                    <input className="tm-input tm-code text-[12px]" placeholder={isAr ? 'الهوية' : 'National ID'} value={qcNationalId} onChange={(e) => setQcNationalId(e.target.value)} />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setQuickCustOpen(false)} className="tm-btn-secondary" style={{ minHeight: '32px' }}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                    <button type="button" onClick={handleQuickCustomer} disabled={!qcName.trim()} className="tm-btn-primary" style={{ minHeight: '32px' }}>{isAr ? 'حفظ' : 'Save'}</button>
                  </div>
                </div>
              )}
            </div>

            {/* Chunk 2: Bidirectional Currency & FX */}
            <div className="space-y-3 border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="text-[12px] font-bold" style={{ color: 'var(--text-muted)' }}>
                {isAr ? '2. المبالغ وسعر الصرف الثنائي' : '2. Bidirectional Amounts & FX Quote'}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'عملة الإرسال *' : 'Source Currency *'}</label>
                  <select className="tm-input w-full" value={sourceCurrencyId} onChange={(e) => { setSourceCurrencyId(e.target.value); setCashboxId(''); }} required>
                    {currencies.filter((c) => c.isActive).map((c) => (
                      <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'عملة التسليم *' : 'Destination Currency *'}</label>
                  <select className="tm-input w-full" value={destCurrencyId} onChange={(e) => setDestCurrencyId(e.target.value)} required>
                    {currencies.filter((c) => c.isActive).map((c) => (
                      <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'المبلغ المرسل' : 'Send Amount'} ({srcCurr?.code}) *</label>
                  <input
                    className="tm-input tm-code w-full font-semibold"
                    type="number"
                    step="any"
                    min="0.01"
                    value={calcDriver === 'SOURCE' ? sourceAmount : (srcNum > 0 ? srcNum.toFixed(srcCurr?.decimalPlaces ?? 2) : '')}
                    onChange={(e) => { setCalcDriver('SOURCE'); setSourceAmount(e.target.value); }}
                    placeholder="1000.00"
                    required
                  />
                  {formatArabicMagnitudeEcho(srcNum, srcCurr?.name) && (
                    <div className="mt-1 text-[12px]" style={{ color: 'var(--brand-ink)' }}>
                      {formatArabicMagnitudeEcho(srcNum, srcCurr?.name)}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'صافي التسليم (قابل للعكس)' : 'Target Payout'} ({destCurr?.code})</label>
                  <input
                    className="tm-input tm-code w-full font-semibold"
                    type="number"
                    step="any"
                    min="0.01"
                    value={calcDriver === 'DEST' ? targetDestAmount : (destNum > 0 ? destNum.toFixed(destCurr?.decimalPlaces ?? 2) : '')}
                    onChange={(e) => { setCalcDriver('DEST'); setTargetDestAmount(e.target.value); }}
                    placeholder="0.00"
                  />
                  {formatArabicMagnitudeEcho(destNum, destCurr?.name) && (
                    <div className="mt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                      {formatArabicMagnitudeEcho(destNum, destCurr?.name)}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold">
                    {isAr ? `سعر الصرف (1 ${srcCurr?.code ?? ''} = ? ${destCurr?.code ?? ''})` : `FX Rate (1 ${srcCurr?.code ?? ''} = ? ${destCurr?.code ?? ''})`}
                  </label>
                  <input
                    className="tm-input tm-code w-full"
                    type="number"
                    step="any"
                    min="0.000001"
                    value={exchangeRate}
                    onChange={(e) => { setExchangeRate(e.target.value); setRateMissing(false); }}
                    disabled={sourceCurrencyId === destCurrencyId}
                    required
                  />
                  {rateMissing && (
                    <div className="mt-1 text-[12px] font-medium" style={{ color: 'var(--state-warning)' }}>
                      {isAr ? 'لا يوجد سعر مسجّل — تم تصفير الحقل لمنع سعر قديم. أدخل السعر يدوياً.' : 'No recorded rate — cleared to prevent stale rate.'}
                    </div>
                  )}
                  {!rateMissing && rateAgeHours !== null && rateAgeHours >= 24 && (
                    <div className="mt-1 text-[12px] font-medium" style={{ color: 'var(--state-warning)' }}>
                      {isAr ? `تحذير: عمر سعر الصرف المسجّل ${Math.floor(rateAgeHours)} ساعة.` : `Warning: FX quote is ${Math.floor(rateAgeHours)}h old.`}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'رسوم التحويل' : 'Sending Fee'} ({srcCurr?.code})</label>
                  <input className="tm-input tm-code w-full" type="number" step="any" min="0" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} />
                </div>
              </div>
            </div>

            {/* Chunk 3: Settlement Cashbox & Notes */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'توريد نقدي إلى صندوق' : 'Cash-In Cashbox'}</label>
                <select className="tm-input w-full" value={cashboxId} onChange={(e) => setCashboxId(e.target.value)}>
                  <option value="">{isAr ? '— بدون حركة صندوق فورية (آجل / شريك) —' : '— Ledger only (no cash-in) —'}</option>
                  {matchingSourceCashboxes.map((cb) => (
                    <option key={cb.id} value={cb.id}>{cb.name} ({formatMoney(cb.currentBalance, cb.currencyCode)})</option>
                  ))}
                </select>
                {projectedSourceCbBalance !== null && selectedSourceCb && (
                  <div className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {isAr ? 'الرصيد المتوقع بعد القيد:' : 'Projected balance:'}{' '}
                    <span className="tm-amount font-semibold">{formatMoney(projectedSourceCbBalance, selectedSourceCb.currencyCode)}</span>
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'ملاحظات التسليم' : 'Notes'}</label>
                <input className="tm-input w-full" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={isAr ? 'تعليمات للمكتب المسلّم...' : 'Payout instructions...'} />
              </div>
            </div>
          </div>

          {/* Sticky CFPB §1005.31 Transparent Waterfall Summary */}
          <div
            className="flex flex-col justify-between border p-5 lg:col-span-5"
            style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-panel)' }}
          >
            <div>
              <div className="border-b pb-2.5 text-[13px] font-bold" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}>
                {isAr ? 'كشف الإفصاح المالي قبل الاعتماد' : 'Pre-Commit Financial Disclosure'}
              </div>
              <div className="mt-4 space-y-2.5 text-[13px]">
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'المبلغ المرسل' : 'Principal Sent'}</span>
                  <span className="tm-amount font-semibold">{formatMoney(srcNum, srcCurr?.code, srcCurr?.decimalPlaces)}</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'رسوم التحويل (العمولة)' : 'Transfer Fee'}</span>
                  <span className="tm-amount font-semibold">{formatMoney(feeNum, srcCurr?.code, srcCurr?.decimalPlaces)}</span>
                </div>
                <div className="flex justify-between border-y py-2 font-bold" style={{ borderColor: 'var(--border-control)' }}>
                  <span>{isAr ? 'إجمالي المطلوب تحصيله' : 'Total Cash to Collect'}</span>
                  <span className="tm-amount">{formatMoney(totalCollected, srcCurr?.code, srcCurr?.decimalPlaces)}</span>
                </div>
                <div className="flex justify-between pt-1">
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'سعر الصرف المجمّد' : 'Frozen FX Rate'}</span>
                  <span className="tm-code font-semibold">1 {srcCurr?.code} = {exchangeRate || '—'} {destCurr?.code}</span>
                </div>
                <div className="pt-3">
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'صافي المبلغ المستحق للمستلم' : 'Net Payout to Receiver'}</div>
                  <div className="tm-amount mt-1 text-[24px] font-bold">
                    {formatMoney(destNum, destCurr?.code, destCurr?.decimalPlaces)}
                  </div>
                </div>
                <div className="mt-3 border-t pt-2.5 text-[12px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  {isAr
                    ? 'تنبيه: الرسوم تُحفظ كمرجع ولا تُرحّل تلقائياً للصندوق حالياً.'
                    : 'Note: feeAmount is stored only; not auto-posted to cashbox yet.'}
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-2">
              <button type="submit" disabled={submitting} className="tm-btn-primary w-full">
                {submitting ? (isAr ? 'جارٍ تسجيل الحوالة...' : 'Saving...') : (isAr ? 'اعتماد وتسجيل الحوالة' : 'Confirm & Create Transfer')}
              </button>
              <button type="button" onClick={() => setCreateOpen(false)} className="tm-btn-secondary w-full">
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Transfer Detail SlideOver */}
      <SlideOver
        open={Boolean(detail)}
        onClose={() => { setDetail(null); onClearSelectedTransfer(); }}
        title={detail ? `${isAr ? 'حوالة' : 'Transfer'} ${detail.transfer.transferNumber}` : ''}
        subtitle={detail ? formatDateTime(detail.transfer.createdAt, locale) : ''}
      >
        {detail && (
          <div className="space-y-5">
            {/* 4-Step Visual Progress Rail (Remitly pattern) */}
            {currentStepIdx >= 0 && (
              <div className="grid grid-cols-4 gap-1.5">
                {progressSteps.map((step, i) => {
                  const done = i <= currentStepIdx;
                  const meta = TRANSFER_STATUS_META[step];
                  return (
                    <div key={step} className="space-y-1">
                      <div className="h-1" style={{ backgroundColor: done ? 'var(--brand-fill)' : 'var(--border-hairline)' }} />
                      <div className="text-[12px] font-semibold" style={{ color: done ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                        {isAr ? meta.ar : meta.en}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Status & Primary Workflow Action */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <StatusBadge
                label={isAr ? (TRANSFER_STATUS_META[detail.transfer.statusCode ?? 'PENDING']?.ar ?? '') : (TRANSFER_STATUS_META[detail.transfer.statusCode ?? 'PENDING']?.en ?? '')}
                tone={TRANSFER_STATUS_META[detail.transfer.statusCode ?? 'PENDING']?.tone ?? 'neutral'}
              />
              <div className="flex flex-wrap gap-2">
                {detail.transfer.statusCode === 'PENDING' && (
                  <>
                    <button type="button" onClick={() => void handleTransition('PROCESSING')} className="tm-btn-secondary" style={{ minHeight: '34px' }}>
                      {isAr ? 'بدء المعالجة' : 'Processing'}
                    </button>
                    <button type="button" onClick={() => void handleTransition('READY')} className="tm-btn-primary" style={{ minHeight: '34px' }}>
                      {isAr ? 'تجهيز للتسليم' : 'Mark Ready'}
                    </button>
                  </>
                )}
                {detail.transfer.statusCode === 'PROCESSING' && (
                  <button type="button" onClick={() => void handleTransition('READY')} className="tm-btn-primary" style={{ minHeight: '34px' }}>
                    {isAr ? 'تجهيز للتسليم' : 'Mark Ready'}
                  </button>
                )}
                {detail.transfer.statusCode === 'READY' && (
                  <button type="button" onClick={openDeliveryModal} className="tm-btn-primary flex items-center gap-1.5" style={{ minHeight: '36px' }}>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{isAr ? 'تسليم للمستلم' : 'Deliver Transfer'}</span>
                  </button>
                )}
                <button type="button" onClick={() => void handleCopyWhatsApp()} className="tm-btn-secondary flex items-center gap-1.5" style={{ minHeight: '34px' }}>
                  <Copy className="h-3.5 w-3.5" />
                  <span>{isAr ? 'نسخ واتساب' : 'Copy'}</span>
                </button>
                <button type="button" onClick={() => setReceiptOpen(true)} className="tm-btn-secondary flex items-center gap-1.5" style={{ minHeight: '34px' }}>
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isAr ? 'إيصال' : 'Receipt'}</span>
                </button>
              </div>
            </div>

            {/* Key Figures Strip */}
            <div className="grid grid-cols-3 border" style={{ borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-panel)' }}>
              <div className="border-e p-3.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'المرسل' : 'Sent'}</div>
                <div className="tm-amount mt-1 text-[16px] font-bold">
                  {formatMoney(detail.transfer.sourceAmount, currById.get(detail.transfer.sourceCurrencyId)?.code)}
                </div>
              </div>
              <div className="border-e p-3.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'سعر الصرف' : 'FX Rate'}</div>
                <div className="tm-code mt-1 text-[14px] font-bold">{Number(detail.transfer.exchangeRate).toFixed(4)}</div>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {isAr ? 'الرسوم:' : 'Fee:'} {formatMoney(detail.transfer.feeAmount, currById.get(detail.transfer.sourceCurrencyId)?.code)}
                </div>
              </div>
              <div className="p-3.5" style={{ backgroundColor: 'var(--bg-surface-subtle)' }}>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'صافي التسليم' : 'Net Payout'}</div>
                <div className="tm-amount mt-1 text-[16px] font-bold">
                  {formatMoney(detail.transfer.destinationAmount, currById.get(detail.transfer.destinationCurrencyId)?.code)}
                </div>
              </div>
            </div>

            {/* Parties */}
            <div className="grid grid-cols-2 gap-4 text-[13px]">
              <div>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'المرسل' : 'Sender'}</div>
                <div className="mt-0.5 font-semibold">{resolvedName(detail.transfer, 'sender')}</div>
              </div>
              <div>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'المستلم' : 'Receiver'}</div>
                <div className="mt-0.5 font-semibold">{resolvedName(detail.transfer, 'receiver')}</div>
              </div>
            </div>

            {/* Verified Delivery Details */}
            {detail.delivery && (
              <div
                className="border p-4 text-[13px]"
                style={{
                  backgroundColor: 'var(--state-success-bg)',
                  borderColor: 'var(--state-success-border)',
                  borderRadius: 'var(--radius-control)'
                }}
              >
                <div className="flex items-center justify-between font-bold" style={{ color: 'var(--state-success)' }}>
                  <span>{isAr ? 'سجل التسليم الموثّق' : 'Verified Delivery Record'}</span>
                  <button type="button" onClick={() => setRevealId((v) => !v)} className="text-[12px] underline">
                    {revealId ? (isAr ? 'إخفاء رقم الهوية' : 'Hide ID') : (isAr ? 'إظهار رقم الهوية' : 'Reveal ID')}
                  </button>
                </div>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2 text-[12px]">
                  <div>{isAr ? 'الاسم المُطابق:' : 'Name:'} <strong>{detail.delivery.verifiedName ?? '—'}</strong></div>
                  <div>{isAr ? 'الهاتف:' : 'Phone:'} <span className="tm-code">{chunkIdentifier(detail.delivery.verifiedPhone)}</span></div>
                  <div>{isAr ? 'الهوية:' : 'ID:'} <span className="tm-code">{revealId ? chunkIdentifier(detail.delivery.verifiedNationalId) : maskNationalId(detail.delivery.verifiedNationalId)}</span></div>
                  <div>{isAr ? 'المبلغ المسلّم:' : 'Delivered:'} <span className="tm-amount font-bold">{formatMoney(detail.delivery.amountDelivered, currById.get(detail.transfer.destinationCurrencyId)?.code)}</span></div>
                </div>
              </div>
            )}

            {/* Charges & Quarantine Cancel */}
            <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="flex items-center justify-between">
                <h4 className="text-[13px] font-bold">{isAr ? `الرسوم والمصاريف (${detail.charges.length})` : `Charges (${detail.charges.length})`}</h4>
                <button type="button" onClick={() => setChargeOpen(true)} className="tm-btn-secondary text-[12px]" style={{ minHeight: '32px' }}>
                  {isAr ? '+ بند مالي' : '+ Add Charge'}
                </button>
              </div>
              {detail.charges.map((ch) => (
                <div key={ch.id} className="flex items-center justify-between border-b py-2 text-[13px]" style={{ borderColor: 'var(--border-hairline)' }}>
                  <span>{ch.description ?? ch.chargeType}</span>
                  <span className="tm-code font-bold" style={{ color: ch.chargeType === 'REVENUE' ? 'var(--state-success)' : 'var(--state-danger)' }}>
                    {ch.chargeType === 'REVENUE' ? '+' : '−'}{formatMoney(ch.amount, currById.get(ch.currencyId)?.code)}
                  </span>
                </div>
              ))}
            </div>

            {/* Status History */}
            <div className="border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
              <h4 className="mb-3 flex items-center gap-1.5 text-[13px] font-bold">
                <Clock className="h-4 w-4" />
                {isAr ? 'سجل مسار الحوالة' : 'Status Timeline'}
              </h4>
              <div className="space-y-3 border-s-2 ps-4" style={{ borderColor: 'var(--border-control)' }}>
                {detail.statusHistory.map((h) => {
                  const m = TRANSFER_STATUS_META[h.statusCode ?? 'PENDING'] ?? TRANSFER_STATUS_META.PENDING;
                  return (
                    <div key={h.id} className="text-[12px]">
                      <div className="flex items-center gap-2">
                        <StatusBadge label={isAr ? m.ar : m.en} tone={m.tone} />
                        <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(h.createdAt, locale)}</span>
                      </div>
                      {h.notes && <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>{h.notes}</p>}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quarantined Reverse-Fitts Danger Zone */}
            {(detail.transfer.statusCode === 'PENDING' || detail.transfer.statusCode === 'PROCESSING' || detail.transfer.statusCode === 'READY') && (
              <div className="flex items-center justify-between border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {isAr ? 'إلغاء الحوالة يُنشئ قيوداً عكسية موثّقة (لا يوجد حذف).' : 'Cancelling posts compensating reversals (never deletes).'}
                </span>
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="flex min-h-[34px] items-center gap-1.5 border px-3 text-[12px] font-semibold"
                  style={{
                    borderRadius: 'var(--radius-control)',
                    borderColor: 'var(--state-danger-border)',
                    backgroundColor: 'var(--state-danger-bg)',
                    color: 'var(--state-danger)'
                  }}
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>{isAr ? 'إلغاء الحوالة' : 'Cancel Transfer'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </SlideOver>

      {/* Active KYC Delivery Modal */}
      <Modal
        open={deliverOpen}
        onClose={() => setDeliverOpen(false)}
        title={isAr ? 'تسليم الحوالة والتحقق الفعلي من الهوية' : 'Deliver Transfer — Active KYC Gate'}
        subtitle={detail ? `${detail.transfer.transferNumber} · ${formatMoney(detail.transfer.destinationAmount, currById.get(detail.transfer.destinationCurrencyId)?.code)}` : ''}
      >
        {detail && (
          <form onSubmit={handleDeliver} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'العميل المستلم *' : 'Receiver *'}</label>
                <select className="tm-input w-full" value={delReceiverId} onChange={(e) => setDelReceiverId(e.target.value)} required>
                  <option value="">{isAr ? '— اختر المستلم —' : '— Select —'}</option>
                  {customers.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'صرف نقدي من صندوق' : 'Payout Cashbox'}</label>
                <select className="tm-input w-full" value={delCashboxId} onChange={(e) => setDelCashboxId(e.target.value)}>
                  <option value="">{isAr ? '— بدون صرف مباشر من الصندوق —' : '— No direct cashbox payout —'}</option>
                  {destCashboxesForDetail.map((cb) => (
                    <option key={cb.id} value={cb.id}>{cb.name} ({formatMoney(cb.currentBalance, cb.currencyCode)})</option>
                  ))}
                </select>
              </div>
            </div>

            {delOverdraft && (
              <div className="flex items-center gap-2 border px-3 py-2 text-[12px] font-semibold" style={{ backgroundColor: 'var(--state-danger-bg)', borderColor: 'var(--state-danger-border)', color: 'var(--state-danger)', borderRadius: 'var(--radius-control)' }}>
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{isAr ? 'رصيد الصندوق المختار غير كافٍ لتغطية صافي مبلغ التسليم.' : 'Insufficient cashbox balance for payout.'}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'الاسم كما يظهر بالهوية *' : 'Verified Name (from ID) *'}</label>
                <input className="tm-input w-full" value={delVerifiedName} onChange={(e) => setDelVerifiedName(e.target.value)} required />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'رقم الهاتف *' : 'Verified Phone *'}</label>
                <input className="tm-input tm-code w-full" value={delVerifiedPhone} onChange={(e) => setDelVerifiedPhone(e.target.value)} required />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'رقم الهوية / الجواز *' : 'National ID / Passport *'}</label>
                <input className="tm-input tm-code w-full" value={delVerifiedNationalId} onChange={(e) => setDelVerifiedNationalId(e.target.value)} required />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'شريك التسليم (اختياري)' : 'Delivery Partner'}</label>
                <select className="tm-input w-full" value={delPartnerId} onChange={(e) => setDelPartnerId(e.target.value)}>
                  <option value="">{isAr ? '— تسليم مباشر من مكتبنا —' : '— Direct Office —'}</option>
                  {partners.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'عمولة التسليم' : 'Delivery Fee'}</label>
                <input className="tm-input tm-code w-full" type="number" step="any" min="0" value={delFee} onChange={(e) => setDelFee(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'الجهة المتحملة للعمولة' : 'Fee Paid By'}</label>
                <select className="tm-input w-full" value={delFeePaidBy} onChange={(e) => setDelFeePaidBy(e.target.value as FeePaidBy)}>
                  {(['PARTNER', 'RECEIVER', 'SENDER', 'CENTER'] as FeePaidBy[]).map((k) => (
                    <option key={k} value={k}>{isAr ? FEE_PAID_BY_LABELS[k].ar : FEE_PAID_BY_LABELS[k].en}</option>
                  ))}
                </select>
              </div>
            </div>

            {delFeePaidBy === 'RECEIVER' && Number(delFee) > 0 && (
              <label className="flex items-center gap-2 border p-3 text-[12px]" style={{ borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
                <input type="checkbox" checked={deductFeeFromReceiver} onChange={(e) => setDeductFeeFromReceiver(e.target.checked)} />
                <span>{isAr ? 'خصم عمولة التسليم من المبلغ الصافي المسلم للمستلم' : 'Deduct delivery fee from payout amount'}</span>
              </label>
            )}

            {delPartnerId && delCashboxId && (
              <div className="border p-3 text-[12px] font-semibold" style={{ backgroundColor: 'var(--state-warning-bg)', borderColor: 'var(--state-warning-border)', color: 'var(--state-warning)', borderRadius: 'var(--radius-control)' }}>
                {isAr
                  ? 'تنبيه محاسبي: تحديد صندوق وشريك تسليم معاً يخصم المبلغ مرتين في الباك إند الحالي — اختر أحدهما فقط حتى يُصلح المبرمج هذا القيد.'
                  : 'Warning: Selecting both payout cashbox and delivery partner double-debits in current backend.'}
              </div>
            )}

            {/* Honest Live Net Cash Handover Summary */}
            <div className="flex items-center justify-between border p-3.5" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-control)', borderRadius: 'var(--radius-control)' }}>
              <span className="text-[13px] font-semibold">{isAr ? 'صافي النقد المُسلّم باليد للمستلم:' : 'Net Cash Handover:'}</span>
              <span className="tm-amount text-[18px] font-bold">
                {formatMoney(delNetPayout, currById.get(detail.transfer.destinationCurrencyId)?.code)}
              </span>
            </div>

            <label className="flex items-start gap-2.5 text-[12px] font-medium">
              <input type="checkbox" className="mt-1" checked={kycConfirmed} onChange={(e) => setKycConfirmed(e.target.checked)} required />
              <span>
                {isAr
                  ? 'أؤكد أنني اطلعت فعلياً على وثيقة الهوية الرسمية الأصلية للمستلم وطابقت الاسم والصورة والرقم.'
                  : 'I confirm physical inspection and match of the receiver’s original government ID.'}
              </span>
            </label>

            <input className="tm-input w-full" placeholder={isAr ? 'ملاحظات التسليم (اختياري)' : 'Delivery notes'} value={delNotes} onChange={(e) => setDelNotes(e.target.value)} />

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDeliverOpen(false)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Cancel'}</button>
              <button type="submit" disabled={submitting || !kycConfirmed || delOverdraft} className="tm-btn-primary">
                {isAr ? 'تأكيد التسليم النهائي' : 'Confirm Delivery'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Danger Cancel Transfer Modal (Cancel-first focus!) */}
      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={isAr ? 'إلغاء الحوالة وإنشاء قيد عكسي' : 'Cancel Transfer (Compensating Reversal)'}
        tone="danger"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCancel} className="space-y-4">
          <p className="border p-3 text-[12px]" style={{ backgroundColor: 'var(--state-danger-bg)', borderColor: 'var(--state-danger-border)', color: 'var(--state-danger)', borderRadius: 'var(--radius-control)' }}>
            {isAr
              ? 'لا يتم حذف السجلات المالية نهائياً. سيُنشئ النظام قيوداً عكسية موثّقة تلقائياً لكل حركة صندوق أو شريك مرتبطة بهذه الحوالة.'
              : 'Financial rows are never deleted. Compensating REVERSAL entries will be posted automatically.'}
          </p>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'سبب الإلغاء الإلزامي (3 أحرف+) *' : 'Mandatory Reason *'}</label>
            <textarea className="tm-input w-full py-2" rows={3} minLength={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setCancelOpen(false)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Keep Transfer'}</button>
            <button type="submit" disabled={submitting} className="tm-btn-danger">{isAr ? 'تأكيد الإلغاء والعكس' : 'Confirm Cancellation'}</button>
          </div>
        </form>
      </Modal>

      {/* Add Charge Modal */}
      <Modal open={chargeOpen} onClose={() => setChargeOpen(false)} title={isAr ? 'إضافة رسوم أو مصاريف للحوالة' : 'Add Transfer Charge'} maxWidth="max-w-md">
        <form onSubmit={handleAddCharge} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'التصنيف المالي *' : 'Category *'}</label>
            <select className="tm-input w-full" value={chgCategoryId} onChange={(e) => setChgCategoryId(e.target.value)} required>
              <option value="">{isAr ? '— اختر التصنيف —' : '— Select —'}</option>
              {categories.filter((c) => c.isActive).map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.categoryType === 'REVENUE' ? (isAr ? 'إيراد' : 'Revenue') : (isAr ? 'مصروف' : 'Expense')})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'المبلغ *' : 'Amount *'}</label>
              <input className="tm-input tm-code w-full" type="number" step="any" min="0.01" value={chgAmount} onChange={(e) => setChgAmount(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold">{isAr ? 'العملة' : 'Currency'}</label>
              <select className="tm-input w-full" value={chgCurrencyId || String(detail?.transfer.sourceCurrencyId ?? '')} onChange={(e) => setChgCurrencyId(e.target.value)}>
                {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
              </select>
            </div>
          </div>
          <select className="tm-input w-full" value={chgCashboxId} onChange={(e) => setChgCashboxId(e.target.value)}>
            <option value="">{isAr ? '— ربط بصندوق (اختياري) —' : '— Optional Cashbox —'}</option>
            {cashboxes.filter((cb) => cb.isActive && cb.currencyId === Number(chgCurrencyId || detail?.transfer.sourceCurrencyId)).map((cb) => (
              <option key={cb.id} value={cb.id}>{cb.name}</option>
            ))}
          </select>
          <input className="tm-input w-full" placeholder={isAr ? 'البيان' : 'Description'} value={chgDesc} onChange={(e) => setChgDesc(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setChargeOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" disabled={submitting} className="tm-btn-primary">{isAr ? 'حفظ البند' : 'Save Charge'}</button>
          </div>
        </form>
      </Modal>

      {/* Monochrome 80mm Thermal Receipt Preview (Teacher Money · Balanced Ledger Seal) */}
      <Modal open={receiptOpen} onClose={() => setReceiptOpen(false)} title={isAr ? 'إيصال حراري 80mm — نسخة العميل' : '80mm Thermal Receipt Preview'} maxWidth="max-w-sm">
        {detail && (
          <div className="space-y-4">
            <div
              id="printable-receipt"
              className="mx-auto max-w-[300px] border p-4 text-[12px]"
              style={{ backgroundColor: '#FFFFFF', color: '#000000', borderColor: '#000000', '--brand-mark-ink': '#000000', '--brand-mark-accent': '#000000' } as React.CSSProperties}
            >
              <div className="flex flex-col items-center border-b border-dashed pb-3 text-center" style={{ borderColor: '#000000' }}>
                <BrandLogo size={42} />
                <div className="mt-1.5 text-[18px] font-bold leading-tight">تيتشــــــر موني</div>
                <div className="tm-latin-track text-[10px] font-semibold">TEACHER MONEY</div>
                <div className="mt-1 text-[12px]">{isAr ? 'إيصال حوالة مالية رسمي' : 'Official Transfer Receipt'}</div>
                <div className="tm-code mt-2 border px-3 py-1 text-[14px] font-bold" style={{ borderColor: '#000000' }}>
                  {detail.transfer.transferNumber}
                </div>
              </div>

              <div className="mt-3 space-y-1.5">
                <div className="flex justify-between"><span>{isAr ? 'التاريخ:' : 'Date:'}</span><span className="tm-code">{formatDateTime(detail.transfer.createdAt, locale)}</span></div>
                <div className="flex justify-between"><span>{isAr ? 'المرسل:' : 'Sender:'}</span><strong>{resolvedName(detail.transfer, 'sender')}</strong></div>
                <div className="flex justify-between"><span>{isAr ? 'المستلم:' : 'Receiver:'}</span><strong>{resolvedName(detail.transfer, 'receiver')}</strong></div>
                <div className="flex justify-between"><span>{isAr ? 'المبلغ:' : 'Amount:'}</span><span className="tm-code font-semibold">{formatMoney(detail.transfer.sourceAmount, currById.get(detail.transfer.sourceCurrencyId)?.code)}</span></div>
                <div className="flex justify-between"><span>{isAr ? 'سعر الصرف:' : 'Rate:'}</span><span className="tm-code">{Number(detail.transfer.exchangeRate).toFixed(4)}</span></div>
                <div className="flex justify-between"><span>{isAr ? 'الرسوم:' : 'Fee:'}</span><span className="tm-code">{formatMoney(detail.transfer.feeAmount, currById.get(detail.transfer.sourceCurrencyId)?.code)}</span></div>
                <div className="mt-2 flex justify-between border-y border-dashed py-2 text-[14px] font-bold" style={{ borderColor: '#000000' }}>
                  <span>{isAr ? 'صافي التسليم:' : 'Net Payout:'}</span>
                  <span className="tm-code">{formatMoney(detail.transfer.destinationAmount, currById.get(detail.transfer.destinationCurrencyId)?.code)}</span>
                </div>
                {detail.delivery && (
                  <div className="flex justify-between text-[12px]">
                    <span>{isAr ? 'هوية المستلم (مقنّعة):' : 'ID (Masked):'}</span>
                    <span className="tm-code">{maskNationalId(detail.delivery.verifiedNationalId)}</span>
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-col items-center border-t border-dashed pt-3 text-center" style={{ borderColor: '#000000' }}>
                <ReceiptVerifyStamp code={detail.transfer.transferNumber} size={64} />
                <div className="mt-1.5 text-[12px]">
                  {isAr ? 'يُسلّم المبلغ للمستلم بعد مطابقة الهوية الرسمية فقط.' : 'Payout strictly subject to official ID check.'}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReceiptOpen(false)} className="tm-btn-secondary">{isAr ? 'إغلاق' : 'Close'}</button>
              <button type="button" onClick={() => window.print()} className="tm-btn-primary flex items-center gap-1.5">
                <Printer className="h-4 w-4" />
                <span>{isAr ? 'طباعة' : 'Print'}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
