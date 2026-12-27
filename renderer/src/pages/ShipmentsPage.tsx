import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PlusCircle, MapPin, Search, Clock, ChevronLeft, ChevronRight } from 'lucide-react';
import { Modal, SlideOver, StatusBadge, EmptyState } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { formatDateTime, formatMoney, SHIPMENT_NEXT_STATES, SHIPMENT_STATUS_META } from '../lib/format';
import type {
  AppLocale, CashboxDto, CurrencyDto, CustomerDto, ExternalPartnerDto,
  ShipmentDetailDto, ShipmentDto, StatusDto, TransferDto, UserDto
} from '../types/api';

const PAGE_SIZE = 20;

export function ShipmentsPage({
  locale,
  user,
  shipments,
  shipmentStatuses,
  customers,
  partners,
  currencies,
  cashboxes,
  transfers,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  user: UserDto;
  shipments: ShipmentDto[];
  shipmentStatuses: StatusDto[];
  customers: CustomerDto[];
  partners: ExternalPartnerDto[];
  currencies: CurrencyDto[];
  cashboxes: CashboxDto[];
  transfers: TransferDto[];
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const perms = useMemo(() => new Set(user.permissions ?? []), [user.permissions]);
  const isAdmin = user.roles.includes('ADMIN');
  const canManage = isAdmin || perms.has('SHIPMENT_MANAGE');

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [serverRows, setServerRows] = useState<ShipmentDto[]>(shipments);
  const [totalRows, setTotalRows] = useState(shipments.length);
  const [totalPages, setTotalPages] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<ShipmentDetailDto | null>(null);

  const [senderKind, setSenderKind] = useState<'CUSTOMER' | 'PARTNER'>('CUSTOMER');
  const [senderCustomerId, setSenderCustomerId] = useState('');
  const [senderPartnerId, setSenderPartnerId] = useState('');
  const [receiverCustomerId, setReceiverCustomerId] = useState('');
  const [externalPartnerId, setExternalPartnerId] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [description, setDescription] = useState('');
  const [weight, setWeight] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [shippingFee, setShippingFee] = useState('0');
  const [currencyId, setCurrencyId] = useState(String(currencies[0]?.id ?? ''));
  const [cashboxId, setCashboxId] = useState('');
  const [transferId, setTransferId] = useState('');
  const [notes, setNotes] = useState('');

  const [nextStatus, setNextStatus] = useState('');
  const [checkpointLoc, setCheckpointLoc] = useState('');
  const [checkpointNotes, setCheckpointNotes] = useState('');

  const custById = new Map(customers.map((c) => [c.id, c]));
  const currById = new Map(currencies.map((c) => [c.id, c]));
  const partnerById = new Map(partners.map((p) => [p.id, p]));

  const fetchShipments = useCallback(async () => {
    try {
      const res = await api.shipments.search({
        ...(query.trim() ? { query: query.trim() } : {}),
        ...(statusFilter ? { statusCode: statusFilter } : {}),
        page,
        pageSize: PAGE_SIZE
      });
      setServerRows(res.rows);
      setTotalRows(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }, [query, statusFilter, page, locale, onToast]);

  useEffect(() => {
    void fetchShipments();
  }, [fetchShipments, shipments]);

  const statusTabs = useMemo(() => {
    if (shipmentStatuses.length > 0) {
      return [...shipmentStatuses].sort((a, b) => a.sortOrder - b.sortOrder).map((s) => ({
        code: s.code,
        label: isAr ? (SHIPMENT_STATUS_META[s.code]?.ar ?? s.name) : (SHIPMENT_STATUS_META[s.code]?.en ?? s.name)
      }));
    }
    return ['REGISTERED', 'RECEIVED', 'IN_TRANSIT', 'ARRIVED', 'READY_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED', 'LOST'].map((code) => ({
      code,
      label: isAr ? (SHIPMENT_STATUS_META[code]?.ar ?? code) : (SHIPMENT_STATUS_META[code]?.en ?? code)
    }));
  }, [shipmentStatuses, isAr]);

  const matchingCashboxes = cashboxes.filter((cb) => cb.isActive && cb.currencyId === Number(currencyId));

  async function openDetail(id: number) {
    try {
      const d = await api.shipments.getById(id);
      setDetail(d);
      setNextStatus((SHIPMENT_NEXT_STATES[d.shipment.statusCode ?? 'REGISTERED'] ?? [])[0] ?? '');
      setCheckpointLoc(''); setCheckpointNotes('');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const feeNum = Number(shippingFee || 0);
    try {
      const created = await api.shipments.create({
        ...(senderKind === 'CUSTOMER' ? { senderCustomerId: Number(senderCustomerId) } : { senderPartnerId: Number(senderPartnerId) }),
        ...(receiverCustomerId ? { receiverCustomerId: Number(receiverCustomerId) } : {}),
        ...(externalPartnerId ? { externalPartnerId: Number(externalPartnerId) } : {}),
        origin: origin || undefined,
        destination: destination || undefined,
        description: description || undefined,
        weight: weight || undefined,
        quantity: Number(quantity || 1),
        shippingFee: shippingFee || '0',
        currencyId: feeNum > 0 || currencyId ? Number(currencyId || currencies[0]?.id) : undefined,
        ...(feeNum > 0 && cashboxId ? { cashboxId: Number(cashboxId) } : {}),
        ...(transferId ? { transferId: Number(transferId) } : {}),
        notes: notes || undefined
      });
      await onRefreshAll();
      await fetchShipments();
      setCreateOpen(false);
      setDetail(created);
      setOrigin(''); setDestination(''); setDescription(''); setWeight(''); setNotes(''); setCashboxId(''); setShippingFee('0'); setExternalPartnerId('');
      onToast('success', isAr ? `تم تسجيل الشحنة ${created.shipment.trackingNumber}` : `Shipment registered`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleUpdateStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !nextStatus) return;
    try {
      const updated = await api.shipments.updateStatus({
        shipmentId: detail.shipment.id,
        statusCode: nextStatus,
        location: checkpointLoc || undefined,
        notes: checkpointNotes || undefined
      });
      setDetail(updated);
      setNextStatus((SHIPMENT_NEXT_STATES[updated.shipment.statusCode ?? ''] ?? [])[0] ?? '');
      setCheckpointLoc(''); setCheckpointNotes('');
      await onRefreshAll();
      await fetchShipments();
      onToast('success', isAr ? 'تم تحديث حالة وموقع الشحنة' : 'Shipment status updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  const allowedNext = detail ? (SHIPMENT_NEXT_STATES[detail.shipment.statusCode ?? ''] ?? []) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">{isAr ? 'الشحنات' : 'Shipments'}</h1>
        {canManage && (
          <button type="button" onClick={() => { setCurrencyId(String(currencies[0]?.id ?? '')); setCreateOpen(true); }} className="tm-btn-primary flex items-center gap-1.5">
            <PlusCircle className="h-4 w-4" /> {isAr ? 'شحنة جديدة' : 'New Shipment'}
          </button>
        )}
      </div>

      <div className="tm-sheet flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => { setStatusFilter(''); setPage(1); }}
            className="min-h-[34px] border px-2.5 text-[12px] font-semibold"
            style={{
              borderRadius: 'var(--radius-control)',
              backgroundColor: statusFilter === '' ? 'var(--brand-fill)' : 'var(--bg-surface)',
              borderColor: statusFilter === '' ? 'var(--brand-fill)' : 'var(--border-hairline)',
              color: statusFilter === '' ? 'var(--brand-fill-fg)' : 'var(--text-secondary)'
            }}
          >
            {isAr ? `الكل (${totalRows})` : `All (${totalRows})`}
          </button>
          {statusTabs.map((st) => {
            const active = statusFilter === st.code;
            return (
              <button
                key={st.code}
                type="button"
                onClick={() => { setStatusFilter(st.code); setPage(1); }}
                className="min-h-[34px] border px-2.5 text-[12px] font-semibold"
                style={{
                  borderRadius: 'var(--radius-control)',
                  backgroundColor: active ? 'var(--brand-fill)' : 'var(--bg-surface)',
                  borderColor: active ? 'var(--brand-fill)' : 'var(--border-hairline)',
                  color: active ? 'var(--brand-fill-fg)' : 'var(--text-secondary)'
                }}
              >
                {st.label}
              </button>
            );
          })}
        </div>
        <div className="relative min-w-[220px]">
          <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input className="tm-input w-full ps-9 text-[13px]" style={{ minHeight: '36px' }} placeholder={isAr ? 'رقم التتبع أو الوجهة...' : 'Tracking # or destination...'} value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        </div>
      </div>

      <div className="tm-sheet overflow-hidden">
        {serverRows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title={isAr ? 'لا توجد شحنات مسجّلة' : 'No shipments found'}
              description={isAr ? 'سجّل أول شحنة أو طرد لمتابعة محطاته.' : 'Register a parcel to track its lifecycle.'}
              action={canManage ? <button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary">{isAr ? '+ تسجيل شحنة' : '+ Register'}</button> : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-[13px]">
              <thead>
                <tr className="border-b text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'رقم التتبع' : 'Tracking #'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'المسار' : 'Route'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الأطراف' : 'Parties'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الكمية / الوزن' : 'Qty / Weight'}</th>
                  <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'أجرة الشحن' : 'Fee'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {serverRows.map((s) => {
                  const meta = SHIPMENT_STATUS_META[s.statusCode ?? 'REGISTERED'] ?? SHIPMENT_STATUS_META.REGISTERED;
                  const curr = s.currencyId ? currById.get(s.currencyId) : undefined;
                  const senderName = s.senderCustomerName ?? s.senderPartnerName ?? (s.senderCustomerId ? custById.get(s.senderCustomerId)?.fullName : s.senderPartnerId ? partnerById.get(s.senderPartnerId)?.name : '—');
                  const recName = s.receiverCustomerName ?? (s.receiverCustomerId ? custById.get(s.receiverCustomerId)?.fullName : '—');
                  return (
                    <tr key={s.id} onClick={() => void openDetail(s.id)} className="tm-table-row cursor-pointer">
                      <td className="tm-code whitespace-nowrap px-4 text-[12px] font-semibold" style={{ color: 'var(--brand-ink)' }}>{s.trackingNumber}</td>
                      <td className="px-4 font-semibold">{s.origin ?? '—'} ← {s.destination ?? '—'}</td>
                      <td className="px-4 text-[12px]">
                        <div>{senderName}</div>
                        <div style={{ color: 'var(--text-muted)' }}>{recName}</div>
                      </td>
                      <td className="px-4 text-[12px]">{s.quantity} {s.weight ? `· ${s.weight} kg` : ''}</td>
                      <td className="px-4 text-end"><span className="tm-amount font-semibold">{formatMoney(s.shippingFee, s.currencyCode ?? curr?.code)}</span></td>
                      <td className="px-4"><StatusBadge label={isAr ? meta.ar : meta.en} tone={meta.tone} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t px-4 py-2.5 text-[12px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                <span>{isAr ? `صفحة ${page} من ${totalPages} (${totalRows} شحنة)` : `Page ${page} of ${totalPages}`}</span>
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
      </div>

      <SlideOver
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `${isAr ? 'تتبع الشحنة' : 'Shipment'} ${detail.shipment.trackingNumber}` : ''}
        subtitle={detail ? `${detail.shipment.origin ?? '—'} ← ${detail.shipment.destination ?? '—'}` : ''}
      >
        {detail && (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-y py-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <StatusBadge
                label={isAr ? (SHIPMENT_STATUS_META[detail.shipment.statusCode ?? 'REGISTERED']?.ar ?? '') : (SHIPMENT_STATUS_META[detail.shipment.statusCode ?? 'REGISTERED']?.en ?? '')}
                tone={SHIPMENT_STATUS_META[detail.shipment.statusCode ?? 'REGISTERED']?.tone ?? 'neutral'}
              />
              <span className="tm-amount text-[15px] font-bold">{formatMoney(detail.shipment.shippingFee, detail.shipment.currencyCode ?? currById.get(detail.shipment.currencyId ?? 0)?.code)}</span>
            </div>

            {detail.shipment.description && <p className="text-[13px] font-medium">{detail.shipment.description}</p>}
            {detail.shipment.notes && <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{detail.shipment.notes}</p>}

            {canManage && allowedNext.length > 0 && (
              <form onSubmit={handleUpdateStatus} className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="text-[13px] font-bold">{isAr ? 'تحديث مرحلة الشحنة' : 'Advance Stage'}</div>
                <select className="tm-input w-full" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} required>
                  {allowedNext.map((code) => (
                    <option key={code} value={code}>{isAr ? SHIPMENT_STATUS_META[code]?.ar : SHIPMENT_STATUS_META[code]?.en}</option>
                  ))}
                </select>
                <input className="tm-input w-full" placeholder={isAr ? 'الموقع الحالي' : 'Location'} value={checkpointLoc} onChange={(e) => setCheckpointLoc(e.target.value)} />
                <input className="tm-input w-full" placeholder={isAr ? 'ملاحظات' : 'Notes'} value={checkpointNotes} onChange={(e) => setCheckpointNotes(e.target.value)} />
                <button type="submit" className="tm-btn-primary w-full">{isAr ? 'حفظ التحديث' : 'Update Status'}</button>
              </form>
            )}

            <div className="border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
              <h4 className="mb-3 flex items-center gap-1.5 text-[13px] font-bold"><Clock className="h-4 w-4" /> {isAr ? 'سجل المحطات' : 'History'}</h4>
              <div className="space-y-3 border-s-2 ps-4" style={{ borderColor: 'var(--border-control)' }}>
                {detail.statusHistory.map((h) => {
                  const m = SHIPMENT_STATUS_META[h.statusCode ?? 'REGISTERED'] ?? SHIPMENT_STATUS_META.REGISTERED;
                  return (
                    <div key={h.id} className="text-[12px]">
                      <div className="flex items-center gap-2">
                        <StatusBadge label={isAr ? m.ar : m.en} tone={m.tone} />
                        <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(h.createdAt, locale)}</span>
                      </div>
                      {h.location && <div className="mt-1 flex items-center gap-1 font-semibold"><MapPin className="h-3.5 w-3.5" style={{ color: 'var(--brand-ink)' }} /> {h.location}</div>}
                      {h.notes && <p style={{ color: 'var(--text-muted)' }}>{h.notes}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </SlideOver>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={isAr ? 'تسجيل شحنة جديدة' : 'Register Shipment'}>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 border p-0.5 text-[12px]" style={{ borderColor: 'var(--border-control)', borderRadius: 'var(--radius-control)' }}>
            {(['CUSTOMER', 'PARTNER'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => { setSenderKind(k); setSenderCustomerId(''); setSenderPartnerId(''); }}
                className="min-h-[34px] font-semibold"
                style={{
                  borderRadius: '2px',
                  backgroundColor: senderKind === k ? 'var(--brand-fill)' : 'transparent',
                  color: senderKind === k ? 'var(--brand-fill-fg)' : 'var(--text-secondary)'
                }}
              >
                {k === 'CUSTOMER' ? (isAr ? 'المرسل: عميل' : 'Sender: Customer') : (isAr ? 'المرسل: شريك' : 'Sender: Partner')}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {senderKind === 'CUSTOMER' ? (
              <select className="tm-input w-full" value={senderCustomerId} onChange={(e) => setSenderCustomerId(e.target.value)} required>
                <option value="">{isAr ? '— العميل المرسل * —' : '— Sender * —'}</option>
                {customers.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
              </select>
            ) : (
              <select className="tm-input w-full" value={senderPartnerId} onChange={(e) => setSenderPartnerId(e.target.value)} required>
                <option value="">{isAr ? '— الشريك المرسل * —' : '— Partner Sender * —'}</option>
                {partners.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <select className="tm-input w-full" value={receiverCustomerId} onChange={(e) => setReceiverCustomerId(e.target.value)}>
              <option value="">{isAr ? '— المستلم (اختياري) —' : '— Receiver —'}</option>
              {customers.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </select>
          </div>

          <select className="tm-input w-full" value={externalPartnerId} onChange={(e) => setExternalPartnerId(e.target.value)}>
            <option value="">{isAr ? '— شركة / شريك الشحن الخارجي (اختياري) —' : '— Carrier Partner (optional) —'}</option>
            {partners.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>

          <div className="grid gap-3 sm:grid-cols-2">
            <input className="tm-input" placeholder={isAr ? 'مدينة الانطلاق' : 'Origin'} value={origin} onChange={(e) => setOrigin(e.target.value)} />
            <input className="tm-input" placeholder={isAr ? 'مدينة الوجهة' : 'Destination'} value={destination} onChange={(e) => setDestination(e.target.value)} />
          </div>
          <input className="tm-input w-full" placeholder={isAr ? 'وصف المحتوى' : 'Description'} value={description} onChange={(e) => setDescription(e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-4">
            <input className="tm-input tm-code" type="number" min="1" placeholder={isAr ? 'العدد' : 'Qty'} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            <input className="tm-input tm-code" type="number" step="any" placeholder={isAr ? 'الوزن kg' : 'Weight'} value={weight} onChange={(e) => setWeight(e.target.value)} />
            <input className="tm-input tm-code" type="number" step="any" min="0" placeholder={isAr ? 'الأجرة' : 'Fee'} value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} />
            <select className="tm-input" value={currencyId} onChange={(e) => { setCurrencyId(e.target.value); setCashboxId(''); }}>
              {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
            </select>
          </div>
          {Number(shippingFee || 0) > 0 && (
            <select className="tm-input w-full" value={cashboxId} onChange={(e) => setCashboxId(e.target.value)}>
              <option value="">{isAr ? '— توريد أجرة الشحن إلى صندوق (اختياري) —' : '— Post fee to cashbox (optional) —'}</option>
              {matchingCashboxes.map((cb) => <option key={cb.id} value={cb.id}>{cb.name} ({formatMoney(cb.currentBalance, cb.currencyCode)})</option>)}
            </select>
          )}
          <select className="tm-input w-full" value={transferId} onChange={(e) => setTransferId(e.target.value)}>
            <option value="">{isAr ? '— ربط بحوالة (اختياري) —' : '— Link Transfer —'}</option>
            {transfers.slice(0, 20).map((t) => <option key={t.id} value={t.id}>{t.transferNumber}</option>)}
          </select>
          <input className="tm-input w-full" placeholder={isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'تسجيل الشحنة' : 'Save'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
