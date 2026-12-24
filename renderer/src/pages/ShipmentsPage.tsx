import React, { useState } from 'react';
import { PlusCircle, MapPin, Search, Clock } from 'lucide-react';
import { Modal, SlideOver, StatusBadge, EmptyState } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { formatDateTime, formatMoney, SHIPMENT_NEXT_STATES, SHIPMENT_STATUS_META } from '../lib/format';
import type { AppLocale, CurrencyDto, CustomerDto, ExternalPartnerDto, ShipmentDetailDto, ShipmentDto, TransferDto } from '../types/api';

export function ShipmentsPage({
  locale,
  shipments,
  customers,
  partners,
  currencies,
  transfers,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  shipments: ShipmentDto[];
  customers: CustomerDto[];
  partners: ExternalPartnerDto[];
  currencies: CurrencyDto[];
  transfers: TransferDto[];
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<ShipmentDetailDto | null>(null);

  const [senderCustomerId, setSenderCustomerId] = useState('');
  const [receiverCustomerId, setReceiverCustomerId] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [description, setDescription] = useState('');
  const [weight, setWeight] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [shippingFee, setShippingFee] = useState('0');
  const [currencyId, setCurrencyId] = useState(String(currencies[0]?.id ?? ''));
  const [transferId, setTransferId] = useState('');

  const [nextStatus, setNextStatus] = useState('');
  const [checkpointLoc, setCheckpointLoc] = useState('');
  const [checkpointNotes, setCheckpointNotes] = useState('');

  const custById = new Map(customers.map((c) => [c.id, c]));
  const currById = new Map(currencies.map((c) => [c.id, c]));
  const partnerById = new Map(partners.map((p) => [p.id, p]));

  const filtered = shipments.filter((s) => {
    if (statusFilter && s.statusCode !== statusFilter) return false;
    if (query.trim() && !s.trackingNumber.toLowerCase().includes(query.toLowerCase()) && !(s.destination ?? '').toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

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
    try {
      const created = await api.shipments.create({
        senderCustomerId: Number(senderCustomerId),
        ...(receiverCustomerId ? { receiverCustomerId: Number(receiverCustomerId) } : {}),
        origin: origin || undefined,
        destination: destination || undefined,
        description: description || undefined,
        weight: weight || undefined,
        quantity: Number(quantity || 1),
        shippingFee: shippingFee || '0',
        currencyId: Number(currencyId || currencies[0]?.id),
        ...(transferId ? { transferId: Number(transferId) } : {})
      });
      await onRefreshAll();
      setCreateOpen(false);
      setDetail(created);
      setOrigin(''); setDestination(''); setDescription(''); setWeight('');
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
        <button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary flex items-center gap-1.5">
          <PlusCircle className="h-4 w-4" /> {isAr ? 'شحنة جديدة' : 'New Shipment'}
        </button>
      </div>

      <div className="tm-sheet flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap gap-1.5">
          {['', 'REGISTERED', 'RECEIVED', 'IN_TRANSIT', 'ARRIVED', 'READY_FOR_DELIVERY', 'DELIVERED'].map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className="min-h-[34px] border px-2.5 text-[12px] font-semibold"
                style={{
                  borderRadius: 'var(--radius-control)',
                  backgroundColor: active ? 'var(--brand-fill)' : 'var(--bg-surface)',
                  borderColor: active ? 'var(--brand-fill)' : 'var(--border-hairline)',
                  color: active ? 'var(--brand-fill-fg)' : 'var(--text-secondary)'
                }}
              >
                {st ? (isAr ? SHIPMENT_STATUS_META[st]?.ar : SHIPMENT_STATUS_META[st]?.en) : (isAr ? `الكل (${shipments.length})` : `All (${shipments.length})`)}
              </button>
            );
          })}
        </div>
        <div className="relative min-w-[220px]">
          <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input className="tm-input w-full ps-9 text-[13px]" style={{ minHeight: '36px' }} placeholder={isAr ? 'رقم التتبع أو الوجهة...' : 'Tracking # or destination...'} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>

      <div className="tm-sheet overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title={isAr ? 'لا توجد شحنات مسجّلة' : 'No shipments found'}
              description={isAr ? 'سجّل أول شحنة أو طرد لمتابعة محطاته.' : 'Register a parcel to track its lifecycle.'}
              action={<button type="button" onClick={() => setCreateOpen(true)} className="tm-btn-primary">{isAr ? '+ تسجيل شحنة' : '+ Register'}</button>}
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
                {filtered.map((s) => {
                  const meta = SHIPMENT_STATUS_META[s.statusCode ?? 'REGISTERED'] ?? SHIPMENT_STATUS_META.REGISTERED;
                  const curr = s.currencyId ? currById.get(s.currencyId) : undefined;
                  const senderName = s.senderCustomerId ? custById.get(s.senderCustomerId)?.fullName : s.senderPartnerId ? partnerById.get(s.senderPartnerId)?.name : '—';
                  const recName = s.receiverCustomerId ? custById.get(s.receiverCustomerId)?.fullName : '—';
                  return (
                    <tr key={s.id} onClick={() => void openDetail(s.id)} className="tm-table-row cursor-pointer">
                      <td className="tm-code whitespace-nowrap px-4 text-[12px] font-semibold" style={{ color: 'var(--brand-ink)' }}>{s.trackingNumber}</td>
                      <td className="px-4 font-semibold">{s.origin ?? '—'} ← {s.destination ?? '—'}</td>
                      <td className="px-4 text-[12px]">
                        <div>{senderName}</div>
                        <div style={{ color: 'var(--text-muted)' }}>{recName}</div>
                      </td>
                      <td className="px-4 text-[12px]">{s.quantity} {s.weight ? `· ${s.weight} kg` : ''}</td>
                      <td className="px-4 text-end"><span className="tm-amount font-semibold">{formatMoney(s.shippingFee, curr?.code)}</span></td>
                      <td className="px-4"><StatusBadge label={isAr ? meta.ar : meta.en} tone={meta.tone} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
              <span className="tm-amount text-[15px] font-bold">{formatMoney(detail.shipment.shippingFee, currById.get(detail.shipment.currencyId ?? 0)?.code)}</span>
            </div>

            {detail.shipment.description && <p className="text-[13px] font-medium">{detail.shipment.description}</p>}

            {allowedNext.length > 0 && (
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
          <div className="grid gap-3 sm:grid-cols-2">
            <select className="tm-input w-full" value={senderCustomerId} onChange={(e) => setSenderCustomerId(e.target.value)} required>
              <option value="">{isAr ? '— العميل المرسل * —' : '— Sender * —'}</option>
              {customers.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </select>
            <select className="tm-input w-full" value={receiverCustomerId} onChange={(e) => setReceiverCustomerId(e.target.value)}>
              <option value="">{isAr ? '— المستلم (اختياري) —' : '— Receiver —'}</option>
              {customers.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input className="tm-input" placeholder={isAr ? 'مدينة الانطلاق' : 'Origin'} value={origin} onChange={(e) => setOrigin(e.target.value)} />
            <input className="tm-input" placeholder={isAr ? 'مدينة الوجهة' : 'Destination'} value={destination} onChange={(e) => setDestination(e.target.value)} />
          </div>
          <input className="tm-input w-full" placeholder={isAr ? 'وصف المحتوى' : 'Description'} value={description} onChange={(e) => setDescription(e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-4">
            <input className="tm-input tm-code" type="number" min="1" placeholder={isAr ? 'العدد' : 'Qty'} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            <input className="tm-input tm-code" type="number" step="any" placeholder={isAr ? 'الوزن kg' : 'Weight'} value={weight} onChange={(e) => setWeight(e.target.value)} />
            <input className="tm-input tm-code" type="number" step="any" min="0" placeholder={isAr ? 'الأجرة' : 'Fee'} value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} />
            <select className="tm-input" value={currencyId} onChange={(e) => setCurrencyId(e.target.value)}>
              {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
            </select>
          </div>
          <select className="tm-input w-full" value={transferId} onChange={(e) => setTransferId(e.target.value)}>
            <option value="">{isAr ? '— ربط بحوالة (اختياري) —' : '— Link Transfer —'}</option>
            {transfers.slice(0, 20).map((t) => <option key={t.id} value={t.id}>{t.transferNumber}</option>)}
          </select>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'تسجيل الشحنة' : 'Save'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
