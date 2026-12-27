import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users, FileText, PlusCircle, Eye, EyeOff, Trash2, Printer, Search, Ban, Pencil, ChevronLeft, ChevronRight
} from 'lucide-react';
import { Modal, StatusBadge, EmptyState } from '../components/ui';
import { BrandLogo } from '../components/BrandLogo';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { chunkIdentifier, formatDateTime, formatMoney, maskNationalId } from '../lib/format';
import type { AppLocale, CurrencyDto, CustomerDto, InvoiceDto, ShipmentDto, TransferDto, UserDto } from '../types/api';

const PAGE_SIZE = 20;

export function CustomersInvoicesPage({
  locale,
  user,
  customers,
  invoices,
  currencies,
  transfers,
  shipments,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  user: UserDto;
  customers: CustomerDto[];
  invoices: InvoiceDto[];
  currencies: CurrencyDto[];
  transfers: TransferDto[];
  shipments: ShipmentDto[];
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const perms = useMemo(() => new Set(user.permissions ?? []), [user.permissions]);
  const isAdmin = user.roles.includes('ADMIN');
  const canCreateCust = isAdmin || perms.has('CUSTOMER_CREATE');
  const canEditCust = isAdmin || perms.has('CUSTOMER_EDIT');
  const canManageInv = isAdmin || perms.has('INVOICE_MANAGE');

  const [tab, setTab] = useState<'customers' | 'invoices'>('customers');
  const [search, setSearch] = useState('');
  const [includeInactiveCust, setIncludeInactiveCust] = useState(false);
  const [custPage, setCustPage] = useState(1);
  const [custRows, setCustRows] = useState<CustomerDto[]>(customers);
  const [custTotal, setCustTotal] = useState(customers.length);
  const [custTotalPages, setCustTotalPages] = useState(1);

  const [invSearch, setInvSearch] = useState('');
  const [invStatus, setInvStatus] = useState('');
  const [invPage, setInvPage] = useState(1);
  const [invRows, setInvRows] = useState<InvoiceDto[]>(invoices);
  const [invTotal, setInvTotal] = useState(invoices.length);
  const [invTotalPages, setInvTotalPages] = useState(1);

  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});

  const [custModal, setCustModal] = useState(false);
  const [editCustomer, setEditCustomer] = useState<CustomerDto | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<CustomerDto | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cNationalId, setCNationalId] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cActive, setCActive] = useState(true);

  const [invModal, setInvModal] = useState(false);
  const [invCustomerId, setInvCustomerId] = useState('');
  const [invTransferId, setInvTransferId] = useState('');
  const [invShipmentId, setInvShipmentId] = useState('');
  const [invCurrencyId, setInvCurrencyId] = useState(String(currencies[0]?.id ?? ''));
  const [invDiscount, setInvDiscount] = useState('0');
  const [invItems, setInvItems] = useState<Array<{ description: string; quantity: string; unitPrice: string }>>([
    { description: isAr ? 'رسوم خدمة حوالة مالية' : 'Transfer service fee', quantity: '1', unitPrice: '25' }
  ]);
  const [viewInvoice, setViewInvoice] = useState<InvoiceDto | null>(null);
  const [cancelInvTarget, setCancelInvTarget] = useState<InvoiceDto | null>(null);
  const [cancelInvReason, setCancelInvReason] = useState('');

  const custById = new Map(customers.map((c) => [c.id, c]));
  const currById = new Map(currencies.map((c) => [c.id, c]));

  const fetchCustomers = useCallback(async () => {
    try {
      const res = await api.customers.search({
        ...(search.trim() ? { query: search.trim() } : {}),
        includeInactive: includeInactiveCust,
        page: custPage,
        pageSize: PAGE_SIZE
      });
      setCustRows(res.rows);
      setCustTotal(res.total);
      setCustTotalPages(res.totalPages);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }, [search, includeInactiveCust, custPage, locale, onToast]);

  const fetchInvoices = useCallback(async () => {
    try {
      const res = await api.invoices.search({
        ...(invSearch.trim() ? { query: invSearch.trim() } : {}),
        ...(invStatus ? { status: invStatus } : {}),
        page: invPage,
        pageSize: PAGE_SIZE
      });
      setInvRows(res.rows);
      setInvTotal(res.total);
      setInvTotalPages(res.totalPages);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }, [invSearch, invStatus, invPage, locale, onToast]);

  useEffect(() => {
    void fetchCustomers();
  }, [fetchCustomers, customers]);

  useEffect(() => {
    void fetchInvoices();
  }, [fetchInvoices, invoices]);

  const subtotal = invItems.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unitPrice || 0), 0);
  const total = Math.max(0, subtotal - Number(invDiscount || 0));

  async function openEditCustomer(c: CustomerDto) {
    try {
      const fresh = await api.customers.getById(c.id);
      setEditCustomer(fresh);
      setCName(fresh.fullName);
      setCPhone(fresh.phone ?? '');
      setCNationalId(fresh.nationalId ?? '');
      setCAddress(fresh.address ?? '');
      setCNotes(fresh.notes ?? '');
      setCActive(fresh.isActive);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.customers.create({ fullName: cName, phone: cPhone || undefined, nationalId: cNationalId || undefined, address: cAddress || undefined, notes: cNotes || undefined });
      await onRefreshAll();
      await fetchCustomers();
      setCustModal(false);
      setCName(''); setCPhone(''); setCNationalId(''); setCAddress(''); setCNotes('');
      onToast('success', isAr ? 'تمت إضافة العميل بنجاح' : 'Customer created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleUpdateCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!editCustomer) return;
    try {
      await api.customers.update({
        id: editCustomer.id,
        fullName: cName.trim(),
        phone: cPhone.trim() || null,
        nationalId: cNationalId.trim() || null,
        address: cAddress.trim() || null,
        notes: cNotes.trim() || null,
        isActive: cActive
      });
      await onRefreshAll();
      await fetchCustomers();
      setEditCustomer(null);
      onToast('success', isAr ? 'تم تحديث بيانات العميل' : 'Customer updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleDeactivateCustomer() {
    if (!deactivateTarget) return;
    try {
      await api.customers.deactivate(deactivateTarget.id);
      await onRefreshAll();
      await fetchCustomers();
      setDeactivateTarget(null);
      onToast('info', isAr ? 'تم إيقاف العميل' : 'Customer deactivated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleOpenInvoice(id: number) {
    try {
      setViewInvoice(await api.invoices.getById(id));
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await api.invoices.create({
        ...(invCustomerId ? { customerId: Number(invCustomerId) } : {}),
        ...(invTransferId ? { transferId: Number(invTransferId) } : {}),
        ...(invShipmentId ? { shipmentId: Number(invShipmentId) } : {}),
        currencyId: Number(invCurrencyId || currencies[0]?.id),
        discount: invDiscount || '0',
        items: invItems.filter((i) => i.description.trim())
      });
      await onRefreshAll();
      await fetchInvoices();
      setInvModal(false);
      setInvShipmentId('');
      setViewInvoice(created);
      onToast('success', isAr ? `تم إصدار الفاتورة ${created.invoiceNumber}` : `Invoice issued`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleConfirmCancelInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelInvTarget) return;
    try {
      const updated = await api.invoices.cancel({ invoiceId: cancelInvTarget.id, reason: cancelInvReason.trim() });
      setViewInvoice(updated);
      setCancelInvTarget(null);
      setCancelInvReason('');
      await onRefreshAll();
      await fetchInvoices();
      onToast('info', isAr ? 'تم إلغاء الفاتورة وتوثيق السبب' : 'Invoice cancelled');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">{isAr ? 'العملاء والفواتير' : 'Customers & Invoices'}</h1>
        <div className="flex gap-2">
          {canCreateCust && (
            <button type="button" onClick={() => { setCName(''); setCPhone(''); setCNationalId(''); setCAddress(''); setCNotes(''); setCustModal(true); }} className="tm-btn-secondary flex items-center gap-1.5 text-[12px]">
              <Users className="h-4 w-4" /> {isAr ? 'عميل جديد' : 'Customer'}
            </button>
          )}
          {canManageInv && (
            <button type="button" onClick={() => { setInvCurrencyId(String(currencies[0]?.id ?? '')); setInvModal(true); }} className="tm-btn-primary flex items-center gap-1.5">
              <PlusCircle className="h-4 w-4" /> {isAr ? 'فاتورة جديدة' : 'New Invoice'}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex border p-0.5" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
          <button
            type="button"
            onClick={() => setTab('customers')}
            className="flex min-h-[34px] items-center gap-1.5 px-3.5 text-[12px] font-semibold"
            style={{ borderRadius: '2px', backgroundColor: tab === 'customers' ? 'var(--bg-surface)' : 'transparent', color: tab === 'customers' ? 'var(--text-primary)' : 'var(--text-muted)' }}
          >
            <Users className="h-3.5 w-3.5" /> {isAr ? `العملاء (${custTotal})` : `Customers (${custTotal})`}
          </button>
          <button
            type="button"
            onClick={() => setTab('invoices')}
            className="flex min-h-[34px] items-center gap-1.5 px-3.5 text-[12px] font-semibold"
            style={{ borderRadius: '2px', backgroundColor: tab === 'invoices' ? 'var(--bg-surface)' : 'transparent', color: tab === 'invoices' ? 'var(--text-primary)' : 'var(--text-muted)' }}
          >
            <FileText className="h-3.5 w-3.5" /> {isAr ? `الفواتير (${invTotal})` : `Invoices (${invTotal})`}
          </button>
        </div>

        {tab === 'customers' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={includeInactiveCust} onChange={(e) => { setIncludeInactiveCust(e.target.checked); setCustPage(1); }} />
              <span>{isAr ? 'إظهار الموقوفين' : 'Include inactive'}</span>
            </label>
            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input className="tm-input w-full ps-9 text-[13px]" style={{ minHeight: '36px' }} placeholder={isAr ? 'بحث بالاسم، الهاتف أو الهوية...' : 'Search name, phone, ID...'} value={search} onChange={(e) => { setSearch(e.target.value); setCustPage(1); }} />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select className="tm-input text-[12px]" style={{ minHeight: '36px' }} value={invStatus} onChange={(e) => { setInvStatus(e.target.value); setInvPage(1); }}>
              <option value="">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              <option value="ISSUED">{isAr ? 'صادرة' : 'Issued'}</option>
              <option value="CANCELLED">{isAr ? 'ملغاة' : 'Cancelled'}</option>
            </select>
            <div className="relative min-w-[200px]">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input className="tm-input w-full ps-9 text-[13px]" style={{ minHeight: '36px' }} placeholder={isAr ? 'رقم الفاتورة...' : 'Invoice #...'} value={invSearch} onChange={(e) => { setInvSearch(e.target.value); setInvPage(1); }} />
            </div>
          </div>
        )}
      </div>

      {tab === 'customers' ? (
        <div className="tm-sheet overflow-hidden">
          {custRows.length === 0 ? (
            <div className="p-5"><EmptyState title={isAr ? 'لا يوجد عملاء' : 'No customers'} description={isAr ? 'أضف أول عميل للبدء.' : 'Add your first customer.'} /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-[13px]">
                <thead>
                  <tr className="border-b text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الاسم الكامل' : 'Full Name'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الهاتف' : 'Phone'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الهوية الوطنية' : 'National ID'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'العنوان' : 'Address'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {custRows.map((c) => {
                    const shown = Boolean(revealedIds[c.id]);
                    return (
                      <tr key={c.id} className="tm-table-row">
                        <td className="px-4 font-bold">{c.fullName}</td>
                        <td className="tm-code px-4 text-[12px]">{chunkIdentifier(c.phone)}</td>
                        <td className="px-4 text-[12px]">
                          <span className="inline-flex items-center gap-2">
                            <span className="tm-code">{shown ? chunkIdentifier(c.nationalId) : maskNationalId(c.nationalId)}</span>
                            {c.nationalId && (
                              <button type="button" onClick={() => setRevealedIds((p) => ({ ...p, [c.id]: !p[c.id] }))} className="opacity-70 hover:opacity-100" aria-label="Toggle ID visibility">
                                {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </button>
                            )}
                          </span>
                        </td>
                        <td className="px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>{c.address ?? '—'}</td>
                        <td className="px-4"><StatusBadge label={c.isActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'موقوف' : 'Inactive')} tone={c.isActive ? 'success' : 'neutral'} /></td>
                        <td className="whitespace-nowrap px-4 text-end">
                          {canEditCust && (
                            <div className="inline-flex gap-1.5">
                              <button type="button" onClick={() => void openEditCustomer(c)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0" style={{ minHeight: '30px' }} title={isAr ? 'تعديل العميل' : 'Edit customer'}>
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {c.isActive && (
                                <button type="button" onClick={() => setDeactivateTarget(c)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0" style={{ minHeight: '30px', color: 'var(--state-danger)' }} title={isAr ? 'إيقاف العميل' : 'Deactivate customer'}>
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {custTotalPages > 1 && (
                <div className="flex items-center justify-between border-t px-4 py-2.5 text-[12px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <span>{isAr ? `صفحة ${custPage} من ${custTotalPages} (${custTotal} عميل)` : `Page ${custPage} of ${custTotalPages}`}</span>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={custPage <= 1} onClick={() => setCustPage((p) => p - 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button type="button" disabled={custPage >= custTotalPages} onClick={() => setCustPage((p) => p + 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="tm-sheet overflow-hidden">
          {invRows.length === 0 ? (
            <div className="p-5"><EmptyState title={isAr ? 'لا توجد فواتير' : 'No invoices yet'} description={isAr ? 'أصدر فاتورة رسوم خدمات أو شحن.' : 'Issue your first invoice.'} /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-[13px]">
                <thead>
                  <tr className="border-b text-[12px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'رقم الفاتورة' : 'Invoice #'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'العميل' : 'Customer'}</th>
                    <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'الإجمالي' : 'Total'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'التاريخ' : 'Date'}</th>
                    <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'عرض' : 'View'}</th>
                  </tr>
                </thead>
                <tbody>
                  {invRows.map((inv) => {
                    const curr = currById.get(inv.currencyId);
                    return (
                      <tr key={inv.id} className="tm-table-row">
                        <td className="tm-code px-4 text-[12px] font-semibold" style={{ color: 'var(--brand-ink)' }}>{inv.invoiceNumber}</td>
                        <td className="px-4">{inv.customerName ?? (inv.customerId ? (custById.get(inv.customerId)?.fullName ?? `#${inv.customerId}`) : '—')}</td>
                        <td className="px-4 text-end"><span className="tm-amount font-bold">{formatMoney(inv.total, inv.currencyCode ?? curr?.code)}</span></td>
                        <td className="px-4"><StatusBadge label={inv.status === 'ISSUED' ? (isAr ? 'صادرة' : 'Issued') : (isAr ? 'ملغاة' : 'Cancelled')} tone={inv.status === 'ISSUED' ? 'success' : 'danger'} /></td>
                        <td className="px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>{formatDateTime(inv.invoiceDate, locale)}</td>
                        <td className="px-4 text-end">
                          <button type="button" onClick={() => void handleOpenInvoice(inv.id)} className="tm-btn-secondary px-2.5 text-[12px]" style={{ minHeight: '30px' }}>
                            {isAr ? 'فتح / طباعة' : 'Open'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {invTotalPages > 1 && (
                <div className="flex items-center justify-between border-t px-4 py-2.5 text-[12px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <span>{isAr ? `صفحة ${invPage} من ${invTotalPages} (${invTotal} فاتورة)` : `Page ${invPage} of ${invTotalPages}`}</span>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={invPage <= 1} onClick={() => setInvPage((p) => p - 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button type="button" disabled={invPage >= invTotalPages} onClick={() => setInvPage((p) => p + 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <Modal open={custModal} onClose={() => setCustModal(false)} title={isAr ? 'إضافة عميل جديد' : 'New Customer'} maxWidth="max-w-md">
        <form onSubmit={handleCreateCustomer} className="space-y-3">
          <input className="tm-input w-full" placeholder={isAr ? 'الاسم الكامل *' : 'Full Name *'} value={cName} onChange={(e) => setCName(e.target.value)} required />
          <input className="tm-input tm-code w-full" placeholder={isAr ? 'رقم الهاتف' : 'Phone'} value={cPhone} onChange={(e) => setCPhone(e.target.value)} />
          <input className="tm-input tm-code w-full" placeholder={isAr ? 'رقم الهوية / الجواز' : 'National ID'} value={cNationalId} onChange={(e) => setCNationalId(e.target.value)} />
          <input className="tm-input w-full" placeholder={isAr ? 'العنوان' : 'Address'} value={cAddress} onChange={(e) => setCAddress(e.target.value)} />
          <input className="tm-input w-full" placeholder={isAr ? 'ملاحظات' : 'Notes'} value={cNotes} onChange={(e) => setCNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCustModal(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ العميل' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editCustomer)} onClose={() => setEditCustomer(null)} title={isAr ? 'تعديل بيانات العميل' : 'Edit Customer'} maxWidth="max-w-md">
        <form onSubmit={handleUpdateCustomer} className="space-y-3">
          <input className="tm-input w-full" placeholder={isAr ? 'الاسم الكامل *' : 'Full Name *'} value={cName} onChange={(e) => setCName(e.target.value)} required />
          <input className="tm-input tm-code w-full" placeholder={isAr ? 'رقم الهاتف' : 'Phone'} value={cPhone} onChange={(e) => setCPhone(e.target.value)} />
          <input className="tm-input tm-code w-full" placeholder={isAr ? 'رقم الهوية / الجواز' : 'National ID'} value={cNationalId} onChange={(e) => setCNationalId(e.target.value)} />
          <input className="tm-input w-full" placeholder={isAr ? 'العنوان' : 'Address'} value={cAddress} onChange={(e) => setCAddress(e.target.value)} />
          <input className="tm-input w-full" placeholder={isAr ? 'ملاحظات' : 'Notes'} value={cNotes} onChange={(e) => setCNotes(e.target.value)} />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={cActive} onChange={(e) => setCActive(e.target.checked)} />
            <span>{isAr ? 'عميل نشط' : 'Active'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditCustomer(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ التعديلات' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(deactivateTarget)} onClose={() => setDeactivateTarget(null)} title={isAr ? `إيقاف العميل: ${deactivateTarget?.fullName ?? ''}` : 'Deactivate Customer'} tone="danger" maxWidth="max-w-md">
        <div className="space-y-4">
          <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            {isAr ? 'سيتم إيقاف العميل دون حذف سجلاته وحوالاته السابقة.' : 'Customer will be deactivated without deleting historical records.'}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setDeactivateTarget(null)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Keep Active'}</button>
            <button type="button" onClick={() => void handleDeactivateCustomer()} className="tm-btn-danger">{isAr ? 'تأكيد الإيقاف' : 'Deactivate'}</button>
          </div>
        </div>
      </Modal>

      <Modal open={invModal} onClose={() => setInvModal(false)} title={isAr ? 'إصدار فاتورة خدمات' : 'Issue Invoice'} maxWidth="max-w-2xl">
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <select className="tm-input text-[12px]" value={invCustomerId} onChange={(e) => setInvCustomerId(e.target.value)}>
              <option value="">{isAr ? '— اختر العميل —' : '— Customer —'}</option>
              {customers.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </select>
            <select className="tm-input text-[12px]" value={invTransferId} onChange={(e) => setInvTransferId(e.target.value)}>
              <option value="">{isAr ? '— حوالة مرتبطة —' : '— Linked Transfer —'}</option>
              {transfers.slice(0, 20).map((t) => <option key={t.id} value={t.id}>{t.transferNumber}</option>)}
            </select>
            <select className="tm-input text-[12px]" value={invShipmentId} onChange={(e) => setInvShipmentId(e.target.value)}>
              <option value="">{isAr ? '— شحنة مرتبطة —' : '— Linked Shipment —'}</option>
              {shipments.slice(0, 20).map((s) => <option key={s.id} value={s.id}>{s.trackingNumber}</option>)}
            </select>
            <select className="tm-input text-[12px]" value={invCurrencyId} onChange={(e) => setInvCurrencyId(e.target.value)}>
              {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px] font-bold">
              <span>{isAr ? 'بنود الفاتورة' : 'Line Items'}</span>
              <button type="button" onClick={() => setInvItems((prev) => [...prev, { description: '', quantity: '1', unitPrice: '0' }])} className="hover:underline" style={{ color: 'var(--brand-ink)' }}>
                {isAr ? '+ إضافة بند' : '+ Add Line'}
              </button>
            </div>
            {invItems.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <input className="tm-input col-span-6 text-[12px]" placeholder={isAr ? 'الوصف' : 'Description'} value={it.description} onChange={(e) => setInvItems((prev) => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))} required />
                <input className="tm-input tm-code col-span-2 text-[12px]" type="number" step="any" min="0.01" value={it.quantity} onChange={(e) => setInvItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))} required />
                <input className="tm-input tm-code col-span-3 text-[12px]" type="number" step="any" min="0" value={it.unitPrice} onChange={(e) => setInvItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))} required />
                <button
                  type="button"
                  disabled={invItems.length <= 1}
                  onClick={() => setInvItems((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 flex items-center justify-center disabled:opacity-30"
                  style={{ color: 'var(--state-danger)' }}
                  aria-label="Remove item"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border p-4 text-[13px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
            <div className="flex items-center gap-2">
              <label className="text-[12px] font-semibold">{isAr ? 'الخصم:' : 'Discount:'}</label>
              <input className="tm-input tm-code w-28 text-[12px]" style={{ minHeight: '34px' }} type="number" step="any" min="0" value={invDiscount} onChange={(e) => setInvDiscount(e.target.value)} />
            </div>
            <div className="text-end">
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{isAr ? 'الفرعي:' : 'Subtotal:'} <span className="tm-amount font-semibold">{formatMoney(subtotal)}</span></div>
              <div className="tm-amount text-[18px] font-bold">{formatMoney(total, currById.get(Number(invCurrencyId))?.code)}</div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setInvModal(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'إصدار الفاتورة' : 'Issue Invoice'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(viewInvoice)} onClose={() => setViewInvoice(null)} title={viewInvoice ? `${isAr ? 'فاتورة' : 'Invoice'} ${viewInvoice.invoiceNumber}` : ''} maxWidth="max-w-lg">
        {viewInvoice && (
          <div className="space-y-4">
            <div
              id="printable-receipt"
              className="border p-5 text-[12px]"
              style={{ backgroundColor: '#FFFFFF', color: '#000000', borderColor: '#000000', '--brand-mark-ink': '#000000', '--brand-mark-accent': '#000000' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: '#000000' }}>
                <div className="flex items-center gap-2.5">
                  <BrandLogo size={32} />
                  <div>
                    <div className="text-[16px] font-bold leading-tight">تيتشــــــر موني</div>
                    <div className="tm-latin-track text-[10px] font-semibold">TEACHER MONEY</div>
                  </div>
                </div>
                <div className="text-end">
                  <div className="tm-code text-[13px] font-bold">{viewInvoice.invoiceNumber}</div>
                  <div className="text-[11px]">{formatDateTime(viewInvoice.invoiceDate, locale)}</div>
                </div>
              </div>
              <table className="mt-3 w-full text-start">
                <thead>
                  <tr className="border-b text-[11px]" style={{ borderColor: '#000000' }}>
                    <th className="py-1.5 text-start">{isAr ? 'البيان' : 'Description'}</th>
                    <th className="py-1.5 text-center">{isAr ? 'الكمية' : 'Qty'}</th>
                    <th className="py-1.5 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                  </tr>
                </thead>
                <tbody>
                  {(viewInvoice.items ?? []).map((it) => (
                    <tr key={it.id} className="border-b" style={{ borderColor: '#D4D4D4' }}>
                      <td className="py-2">{it.description}</td>
                      <td className="tm-code py-2 text-center">{Number(it.quantity)}</td>
                      <td className="tm-code py-2 text-end font-semibold">{formatMoney(it.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 space-y-1 text-end">
                <div>{isAr ? 'الخصم:' : 'Discount:'} <span className="tm-code">{formatMoney(viewInvoice.discount)}</span></div>
                <div className="text-[15px] font-bold">{isAr ? 'الإجمالي المستحق:' : 'Total Due:'} <span className="tm-code">{formatMoney(viewInvoice.total, viewInvoice.currencyCode ?? currById.get(viewInvoice.currencyId)?.code)}</span></div>
              </div>
            </div>
            <div className="flex justify-between gap-2">
              {canManageInv && viewInvoice.status === 'ISSUED' ? (
                <button
                  type="button"
                  onClick={() => { setCancelInvTarget(viewInvoice); setCancelInvReason(''); }}
                  className="flex min-h-[36px] items-center gap-1.5 border px-3 text-[12px] font-semibold"
                  style={{ borderRadius: 'var(--radius-control)', borderColor: 'var(--state-danger-border)', backgroundColor: 'var(--state-danger-bg)', color: 'var(--state-danger)' }}
                >
                  <Ban className="h-3.5 w-3.5" /> {isAr ? 'إلغاء الفاتورة' : 'Cancel Invoice'}
                </button>
              ) : <div />}
              <div className="flex gap-2">
                <button type="button" onClick={() => setViewInvoice(null)} className="tm-btn-secondary">{isAr ? 'إغلاق' : 'Close'}</button>
                <button type="button" onClick={() => window.print()} className="tm-btn-primary flex items-center gap-1.5"><Printer className="h-4 w-4" /> {isAr ? 'طباعة' : 'Print'}</button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(cancelInvTarget)}
        onClose={() => setCancelInvTarget(null)}
        title={isAr ? `إلغاء الفاتورة ${cancelInvTarget?.invoiceNumber ?? ''}` : `Cancel Invoice ${cancelInvTarget?.invoiceNumber ?? ''}`}
        tone="danger"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmCancelInvoice} className="space-y-3">
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            {isAr ? 'أدخل سبب الإلغاء الإلزامي (3 أحرف على الأقل) لتوثيقه في سجل التدقيق.' : 'Enter a mandatory cancellation reason (min 3 chars).'}
          </p>
          <input className="tm-input w-full" minLength={3} placeholder={isAr ? 'سبب الإلغاء *' : 'Reason *'} value={cancelInvReason} onChange={(e) => setCancelInvReason(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" autoFocus onClick={() => setCancelInvTarget(null)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Keep Invoice'}</button>
            <button type="submit" className="tm-btn-danger">{isAr ? 'تأكيد الإلغاء' : 'Confirm Cancel'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
