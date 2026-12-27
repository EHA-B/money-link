import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Coins, TrendingUp, Tag, UserCog, PlusCircle, KeyRound, Pencil, Ban, Shield, ChevronLeft, ChevronRight } from 'lucide-react';
import { EmptyState, MetaLabel, Modal, StatusBadge } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { chunkIdentifier, formatDateTime, hoursSince } from '../lib/format';
import type { AppLocale, CurrencyDto, ExchangeRateDto, FinancialCategoryDto, RoleDto, UserDto } from '../types/api';

const RATES_PAGE_SIZE = 20;

export function ReferencePage({
  locale,
  user,
  currencies,
  rates,
  categories,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  user: UserDto;
  currencies: CurrencyDto[];
  rates: ExchangeRateDto[];
  categories: FinancialCategoryDto[];
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const perms = useMemo(() => new Set(user.permissions ?? []), [user.permissions]);
  const isAdmin = user.roles.includes('ADMIN');
  const canManageSettings = isAdmin || perms.has('SETTINGS_MANAGE');
  const canManageRates = isAdmin || perms.has('EXCHANGE_RATE_MANAGE') || perms.has('SETTINGS_MANAGE');
  const canManageUsers = isAdmin || perms.has('USER_MANAGE');

  const [tab, setTab] = useState<'fx' | 'categories' | 'users'>('fx');
  const [users, setUsers] = useState<UserDto[]>([]);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [usersForbidden, setUsersForbidden] = useState(false);

  // FX Rate form + filters
  const [fromCurr, setFromCurr] = useState(String(currencies[0]?.id ?? ''));
  const [toCurr, setToCurr] = useState(String(currencies[1]?.id ?? currencies[0]?.id ?? ''));
  const [rateVal, setRateVal] = useState('');
  const [rateType, setRateType] = useState('STANDARD');
  const [rateEffectiveAt, setRateEffectiveAt] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [ratePage, setRatePage] = useState(1);
  const [rateRows, setRateRows] = useState<ExchangeRateDto[]>(rates);
  const [rateTotal, setRateTotal] = useState(rates.length);
  const [rateTotalPages, setRateTotalPages] = useState(1);

  // Currency create/edit
  const [currModal, setCurrModal] = useState(false);
  const [editCurr, setEditCurr] = useState<CurrencyDto | null>(null);
  const [cCode, setCCode] = useState('');
  const [cName, setCName] = useState('');
  const [cSymbol, setCSymbol] = useState('');
  const [cDecimals, setCDecimals] = useState('2');
  const [cActive, setCActive] = useState(true);

  // Category create/edit
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'REVENUE' | 'EXPENSE'>('REVENUE');
  const [catDesc, setCatDesc] = useState('');
  const [editCat, setEditCat] = useState<FinancialCategoryDto | null>(null);
  const [eCatName, setECatName] = useState('');
  const [eCatDesc, setECatDesc] = useState('');
  const [eCatActive, setECatActive] = useState(true);

  // Users create/edit/roles
  const [userModal, setUserModal] = useState(false);
  const [uUsername, setUUsername] = useState('');
  const [uFullName, setUFullName] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRoleIds, setURoleIds] = useState<number[]>([]);

  const [editUser, setEditUser] = useState<UserDto | null>(null);
  const [euFullName, setEuFullName] = useState('');
  const [euPhone, setEuPhone] = useState('');
  const [euActive, setEuActive] = useState(true);

  const [rolesUser, setRolesUser] = useState<UserDto | null>(null);
  const [assignRoleIds, setAssignRoleIds] = useState<number[]>([]);

  const [pwdModal, setPwdModal] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');

  const currById = new Map(currencies.map((c) => [c.id, c]));

  const fetchRates = useCallback(async () => {
    try {
      const res = await api.reference.listExchangeRates({
        ...(filterFrom ? { fromCurrencyId: Number(filterFrom) } : {}),
        ...(filterTo ? { toCurrencyId: Number(filterTo) } : {}),
        page: ratePage,
        pageSize: RATES_PAGE_SIZE
      });
      setRateRows(res.rows);
      setRateTotal(res.total);
      setRateTotalPages(res.totalPages);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }, [filterFrom, filterTo, ratePage, locale, onToast]);

  useEffect(() => {
    void fetchRates();
  }, [fetchRates, rates]);

  useEffect(() => {
    const active = currencies.filter((c) => c.isActive);
    if (!fromCurr && active[0]) setFromCurr(String(active[0].id));
    if (!toCurr && (active[1] ?? active[0])) setToCurr(String((active[1] ?? active[0]).id));
  }, [currencies, fromCurr, toCurr]);

  const loadUsers = useCallback(async () => {
    if (!canManageUsers) {
      setUsersForbidden(true);
      return;
    }
    setUsersForbidden(false);
    try {
      const [u, r] = await Promise.all([api.users.list(), api.users.listRoles()]);
      setUsers(u);
      setRoles(r);
      if (uRoleIds.length === 0 && r.length > 0) {
        const preferred = r.find((role) => role.name === 'CASHIER') ?? r[0];
        setURoleIds([preferred.id]);
      }
    } catch {
      setUsersForbidden(true);
    }
  }, [canManageUsers, uRoleIds.length]);

  useEffect(() => {
    if (tab === 'users') void loadUsers();
  }, [tab, loadUsers]);

  async function handleRecordRate(e: React.FormEvent) {
    e.preventDefault();
    if (fromCurr === toCurr) {
      onToast('error', isAr ? 'يجب اختيار عملتين مختلفتين لتسجيل سعر الصرف' : 'Select two distinct currencies');
      return;
    }
    try {
      await api.reference.recordExchangeRate({
        fromCurrencyId: Number(fromCurr),
        toCurrencyId: Number(toCurr),
        rate: rateVal,
        rateType: rateType.trim() || 'STANDARD',
        ...(rateEffectiveAt ? { effectiveAt: new Date(rateEffectiveAt).toISOString() } : {})
      });
      await onRefreshAll();
      await fetchRates();
      setRateVal('');
      setRateEffectiveAt('');
      onToast('success', isAr ? 'تم تسجيل سعر الصرف في السجل التاريخي' : 'Exchange rate recorded');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateCurrency(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.reference.createCurrency({
        code: cCode.trim().toUpperCase(),
        name: cName.trim(),
        symbol: (cSymbol || cCode).trim(),
        decimalPlaces: Math.min(4, Math.max(0, Number(cDecimals) || 2))
      });
      await onRefreshAll();
      setCurrModal(false);
      setCCode(''); setCName(''); setCSymbol(''); setCDecimals('2');
      onToast('success', isAr ? 'تمت إضافة العملة بنجاح' : 'Currency created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleUpdateCurrency(e: React.FormEvent) {
    e.preventDefault();
    if (!editCurr) return;
    try {
      await api.reference.updateCurrency({
        id: editCurr.id,
        name: cName.trim(),
        symbol: cSymbol.trim() || null,
        decimalPlaces: Math.min(4, Math.max(0, Number(cDecimals) || 2)),
        isActive: cActive
      });
      await onRefreshAll();
      setEditCurr(null);
      onToast('success', isAr ? 'تم تحديث العملة بنجاح' : 'Currency updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleDeactivateCurrency(id: number) {
    try {
      await api.reference.deactivateCurrency(id);
      await onRefreshAll();
      onToast('info', isAr ? 'تم إيقاف العملة' : 'Currency deactivated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.reference.createCategory({
        name: catName.trim(),
        categoryType: catType,
        ...(catDesc.trim() ? { description: catDesc.trim() } : {})
      });
      await onRefreshAll();
      setCatName(''); setCatDesc('');
      onToast('success', isAr ? 'تم إضافة التصنيف المالي' : 'Category added');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleUpdateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!editCat) return;
    try {
      await api.reference.updateCategory({
        id: editCat.id,
        name: eCatName.trim(),
        description: eCatDesc.trim() || null,
        isActive: eCatActive
      });
      await onRefreshAll();
      setEditCat(null);
      onToast('success', isAr ? 'تم تحديث التصنيف المالي' : 'Category updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleDeactivateCategory(id: number) {
    try {
      await api.reference.deactivateCategory(id);
      await onRefreshAll();
      onToast('info', isAr ? 'تم إيقاف التصنيف' : 'Category deactivated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (uRoleIds.length === 0) {
      onToast('error', isAr ? 'يجب اختيار دور واحد على الأقل للمستخدم' : 'Select at least one role');
      return;
    }
    try {
      await api.users.create({
        username: uUsername.trim(),
        fullName: uFullName.trim(),
        password: uPassword,
        phone: uPhone.trim() || undefined,
        roleIds: uRoleIds
      });
      await loadUsers();
      setUserModal(false);
      setUUsername(''); setUFullName(''); setUPassword(''); setUPhone('');
      onToast('success', isAr ? 'تم إنشاء حساب المستخدم بنجاح' : 'User created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleUpdateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editUser) return;
    try {
      await api.users.update({
        userId: editUser.id,
        fullName: euFullName.trim(),
        phone: euPhone.trim() || null,
        isActive: euActive
      });
      await loadUsers();
      setEditUser(null);
      onToast('success', isAr ? 'تم تحديث حساب المستخدم' : 'User updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleDeactivateUser(userId: number) {
    try {
      await api.users.deactivate(userId);
      await loadUsers();
      onToast('info', isAr ? 'تم إيقاف المستخدم' : 'User deactivated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleAssignRoles(e: React.FormEvent) {
    e.preventDefault();
    if (!rolesUser) return;
    if (assignRoleIds.length === 0) {
      onToast('error', isAr ? 'يجب اختيار دور واحد على الأقل' : 'Select at least one role');
      return;
    }
    try {
      await api.users.assignRoles({ userId: rolesUser.id, roleIds: assignRoleIds });
      await loadUsers();
      setRolesUser(null);
      onToast('success', isAr ? 'تم تحديث أدوار المستخدم' : 'Roles updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.auth.changePassword({ currentPassword: curPwd, newPassword: newPwd });
      setPwdModal(false);
      setCurPwd(''); setNewPwd('');
      onToast('success', isAr ? 'تم تغيير كلمة المرور بنجاح' : 'Password updated');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  const tabs: Array<{ id: 'fx' | 'categories' | 'users'; label: string; icon: React.ReactNode }> = [
    { id: 'fx', label: isAr ? 'العملات وأسعار الصرف' : 'Currencies & FX', icon: <TrendingUp className="h-4 w-4" /> },
    { id: 'categories', label: isAr ? 'التصنيفات المالية' : 'Financial Categories', icon: <Tag className="h-4 w-4" /> },
    { id: 'users', label: isAr ? 'المستخدمون والأدوار' : 'Users & Roles', icon: <UserCog className="h-4 w-4" /> }
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <h1 className="text-[22px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
          {isAr ? 'أسعار الصرف والمستخدمون' : 'FX Rates & Users'}
        </h1>
        <button type="button" onClick={() => setPwdModal(true)} className="tm-btn-secondary flex items-center gap-1.5">
          <KeyRound className="h-4 w-4" />
          <span>{isAr ? 'كلمة المرور' : 'Password'}</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1 border-b" style={{ borderColor: 'var(--border-hairline)' }} role="tablist">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className="-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-semibold transition-colors"
              style={{
                borderBottomColor: active ? 'var(--brand-fill)' : 'transparent',
                color: active ? 'var(--brand-ink)' : 'var(--text-muted)'
              }}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'fx' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="tm-sheet p-4">
              <div className="mb-3 flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <h2 className="flex items-center gap-2 text-[14px] font-bold">
                  <Coins className="h-4 w-4" style={{ color: 'var(--brand-ink)' }} />
                  <span>{isAr ? 'العملات المدعومة' : 'Currencies'}</span>
                </h2>
                {canManageSettings && (
                  <button
                    type="button"
                    onClick={() => { setCCode(''); setCName(''); setCSymbol(''); setCDecimals('2'); setCurrModal(true); }}
                    className="tm-btn-primary px-3 text-[12px]"
                    style={{ minHeight: '34px' }}
                  >
                    {isAr ? '+ عملة جديدة' : '+ Currency'}
                  </button>
                )}
              </div>
              {currencies.length === 0 ? (
                <EmptyState title={isAr ? 'لا توجد عملات' : 'No currencies'} description={isAr ? 'أضف أول عملة لتفعيل الصناديق والحوالات.' : 'Add a currency to enable cashboxes and transfers.'} />
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                  {currencies.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2 py-2.5 text-[13px]">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="tm-code font-bold" style={{ color: 'var(--text-primary)' }}>{c.code}</span>
                        <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{c.name}</span>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>({c.decimalPlaces}d)</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <MetaLabel label={c.isActive ? (isAr ? 'نشطة' : 'Active') : (isAr ? 'موقوفة' : 'Inactive')} />
                        {canManageSettings && (
                          <>
                            <button
                              type="button"
                              onClick={() => { setEditCurr(c); setCName(c.name); setCSymbol(c.symbol ?? ''); setCDecimals(String(c.decimalPlaces)); setCActive(c.isActive); }}
                              className="tm-btn-secondary flex h-7 w-7 items-center justify-center px-0"
                              style={{ minHeight: '28px' }}
                              title={isAr ? 'تعديل العملة' : 'Edit currency'}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            {c.isActive && (
                              <button
                                type="button"
                                onClick={() => void handleDeactivateCurrency(c.id)}
                                className="tm-btn-secondary flex h-7 w-7 items-center justify-center px-0"
                                style={{ minHeight: '28px', color: 'var(--state-danger)' }}
                                title={isAr ? 'إيقاف العملة' : 'Deactivate currency'}
                              >
                                <Ban className="h-3 w-3" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canManageRates && (
              <form onSubmit={handleRecordRate} className="tm-sheet space-y-3 p-4">
                <div className="border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                  <h2 className="text-[14px] font-bold">{isAr ? 'تسجيل سعر صرف' : 'New FX Rate'}</h2>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1 text-[12px]">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'من عملة' : 'From'}</span>
                    <select className="tm-input w-full text-[13px]" value={fromCurr} onChange={(e) => setFromCurr(e.target.value)}>
                      {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-[12px]">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'إلى عملة' : 'To'}</span>
                    <select className="tm-input w-full text-[13px]" value={toCurr} onChange={(e) => setToCurr(e.target.value)}>
                      {currencies.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1 text-[12px]">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'سعر التحويل' : 'Rate'}</span>
                    <input className="tm-input tm-code w-full" type="number" step="any" min="0.000001" placeholder="3.75" value={rateVal} onChange={(e) => setRateVal(e.target.value)} required />
                  </label>
                  <label className="block space-y-1 text-[12px]">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'نوع السعر' : 'Rate Type'}</span>
                    <input className="tm-input tm-code w-full" placeholder="STANDARD" value={rateType} onChange={(e) => setRateType(e.target.value)} />
                  </label>
                </div>
                <label className="block space-y-1 text-[12px]">
                  <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'تاريخ السريان (اختياري)' : 'Effective At (optional)'}</span>
                  <input className="tm-input tm-code w-full text-[12px]" type="datetime-local" value={rateEffectiveAt} onChange={(e) => setRateEffectiveAt(e.target.value)} />
                </label>
                <button type="submit" className="tm-btn-primary w-full">
                  {isAr ? 'اعتماد السعر في السجل التاريخي' : 'Record Rate'}
                </button>
              </form>
            )}
          </div>

          <div className="tm-sheet overflow-hidden lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="text-[14px] font-bold">{isAr ? 'السجل التاريخي لأسعار الصرف' : 'Exchange Rate History'}</h2>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <select className="tm-input text-[12px]" style={{ minHeight: '32px' }} value={filterFrom} onChange={(e) => { setFilterFrom(e.target.value); setRatePage(1); }}>
                  <option value="">{isAr ? 'من: الكل' : 'From: All'}</option>
                  {currencies.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                </select>
                <span>→</span>
                <select className="tm-input text-[12px]" style={{ minHeight: '32px' }} value={filterTo} onChange={(e) => { setFilterTo(e.target.value); setRatePage(1); }}>
                  <option value="">{isAr ? 'إلى: الكل' : 'To: All'}</option>
                  {currencies.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                </select>
                <span style={{ color: 'var(--text-muted)' }}>({rateTotal})</span>
              </div>
            </div>
            {rateRows.length === 0 ? (
              <div className="p-4">
                <EmptyState title={isAr ? 'لا توجد أسعار صرف مسجّلة' : 'No FX rates recorded'} description={isAr ? 'سجّل أول زوج عملات لتفعيل الحاسبة التلقائية في مكتب الحوالات.' : 'Record a currency pair to enable transfer conversion.'} />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[13px]">
                  <thead>
                    <tr className="border-b text-[12px] font-semibold" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الزوج' : 'Pair'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'سعر الصرف' : 'Rate'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'النوع' : 'Type'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'تاريخ السريان' : 'Effective At'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'حالة التحديث' : 'Freshness'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rateRows.map((r) => {
                      const ageHours = hoursSince(r.effectiveAt);
                      const isFuture = new Date(r.effectiveAt).getTime() > Date.now();
                      const isStale = !isFuture && ageHours >= 24;
                      return (
                        <tr key={r.id} className="tm-table-row">
                          <td className="px-4 py-2.5"><span className="tm-code font-bold">{currById.get(r.fromCurrencyId)?.code ?? `#${r.fromCurrencyId}`} → {currById.get(r.toCurrencyId)?.code ?? `#${r.toCurrencyId}`}</span></td>
                          <td className="px-4 py-2.5"><span className="tm-amount font-bold" style={{ color: 'var(--brand-ink)' }}>{Number(r.rate).toLocaleString('en-US', { maximumFractionDigits: 6 })}</span></td>
                          <td className="px-4 py-2.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>{r.rateType}</td>
                          <td className="px-4 py-2.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>{formatDateTime(r.effectiveAt, locale)}</td>
                          <td className="px-4 py-2.5">
                            {isFuture ? (
                              <StatusBadge label={isAr ? 'تاريخ مستقبلي' : 'Future-dated'} tone="warning" />
                            ) : isStale ? (
                              <StatusBadge label={isAr ? `قديم (+${Math.floor(ageHours)}س)` : `Stale (+${Math.floor(ageHours)}h)`} tone="warning" />
                            ) : (
                              <MetaLabel label={isAr ? 'حديث' : 'Current'} />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {rateTotalPages > 1 && (
                  <div className="flex items-center justify-between border-t px-4 py-2.5 text-[12px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                    <span>{isAr ? `صفحة ${ratePage} من ${rateTotalPages}` : `Page ${ratePage} of ${rateTotalPages}`}</span>
                    <div className="flex gap-1.5">
                      <button type="button" disabled={ratePage <= 1} onClick={() => setRatePage((p) => p - 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <button type="button" disabled={ratePage >= rateTotalPages} onClick={() => setRatePage((p) => p + 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {canManageSettings && (
            <form onSubmit={handleCreateCategory} className="tm-sheet h-fit space-y-3 p-4 lg:col-span-4">
              <h2 className="border-b pb-2.5 text-[14px] font-bold" style={{ borderColor: 'var(--border-hairline)' }}>
                {isAr ? 'إضافة تصنيف مالي جديد' : 'Add Financial Category'}
              </h2>
              <label className="block space-y-1 text-[12px]">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'اسم التصنيف' : 'Category Name'}</span>
                <input className="tm-input w-full" placeholder={isAr ? 'مثال: عمولة تسليم خارجية' : 'e.g. Delivery Commission'} value={catName} onChange={(e) => setCatName(e.target.value)} required />
              </label>
              <label className="block space-y-1 text-[12px]">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'النوع' : 'Type'}</span>
                <select className="tm-input w-full" value={catType} onChange={(e) => setCatType(e.target.value as 'REVENUE' | 'EXPENSE')}>
                  <option value="REVENUE">{isAr ? 'إيراد (REVENUE)' : 'Revenue'}</option>
                  <option value="EXPENSE">{isAr ? 'مصروف (EXPENSE)' : 'Expense'}</option>
                </select>
              </label>
              <label className="block space-y-1 text-[12px]">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'الوصف (اختياري)' : 'Description (optional)'}</span>
                <input className="tm-input w-full" placeholder={isAr ? 'وصف مختصر...' : 'Short description...'} value={catDesc} onChange={(e) => setCatDesc(e.target.value)} />
              </label>
              <button type="submit" className="tm-btn-primary w-full">{isAr ? 'حفظ التصنيف' : 'Save Category'}</button>
            </form>
          )}

          <div className={`tm-sheet overflow-hidden ${canManageSettings ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
            <div className="border-b px-4 py-3 text-[14px] font-bold" style={{ borderColor: 'var(--border-hairline)' }}>
              {isAr ? 'التصنيفات المعتمدة' : 'Configured Categories'}
            </div>
            {categories.length === 0 ? (
              <div className="p-4">
                <EmptyState title={isAr ? 'لا توجد تصنيفات مالية' : 'No categories'} description={isAr ? 'أضف تصنيفات الإيرادات والمصروفات لاستخدامها في قيود الحوالات.' : 'Add revenue and expense categories for transfer charges.'} />
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                {categories.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
                        <span>{c.name}</span>
                        {!c.isActive && <StatusBadge label={isAr ? 'موقوف' : 'Inactive'} tone="neutral" />}
                      </div>
                      {c.description && <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>{c.description}</div>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge label={c.categoryType === 'REVENUE' ? (isAr ? 'إيراد' : 'Revenue') : (isAr ? 'مصروف' : 'Expense')} tone={c.categoryType === 'REVENUE' ? 'success' : 'warning'} />
                      {canManageSettings && (
                        <>
                          <button
                            type="button"
                            onClick={() => { setEditCat(c); setECatName(c.name); setECatDesc(c.description ?? ''); setECatActive(c.isActive); }}
                            className="tm-btn-secondary flex h-7 w-7 items-center justify-center px-0"
                            style={{ minHeight: '28px' }}
                            title={isAr ? 'تعديل التصنيف' : 'Edit category'}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          {c.isActive && (
                            <button
                              type="button"
                              onClick={() => void handleDeactivateCategory(c.id)}
                              className="tm-btn-secondary flex h-7 w-7 items-center justify-center px-0"
                              style={{ minHeight: '28px', color: 'var(--state-danger)' }}
                              title={isAr ? 'إيقاف التصنيف' : 'Deactivate category'}
                            >
                              <Ban className="h-3 w-3" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={() => setUserModal(true)} className="tm-btn-primary flex items-center gap-1.5" disabled={usersForbidden}>
              <PlusCircle className="h-4 w-4" />
              <span>{isAr ? 'مستخدم جديد' : 'New User'}</span>
            </button>
          </div>

          {usersForbidden ? (
            <EmptyState title={isAr ? 'صلاحية غير كافية لعرض المستخدمين' : 'Insufficient permission'} description={isAr ? 'يتطلب هذا القسم صلاحية USER_MANAGE.' : 'This section requires the USER_MANAGE permission.'} />
          ) : (
            <div className="tm-sheet overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[13px]">
                  <thead>
                    <tr className="border-b text-[12px] font-semibold" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الاسم الكامل' : 'Full Name'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'اسم المستخدم' : 'Username'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الأدوار' : 'Roles'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                      <th className="px-4 py-2.5 text-end">{isAr ? 'إجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} className="tm-table-row">
                        <td className="px-4 py-2.5 font-semibold">{u.fullName}</td>
                        <td className="px-4 py-2.5"><span className="tm-code text-[12px]">{u.username}</span></td>
                        <td className="px-4 py-2.5"><span className="tm-code text-[12px]">{chunkIdentifier(u.phone)}</span></td>
                        <td className="px-4 py-2.5"><div className="flex flex-wrap gap-2">{u.roles.map((r) => <MetaLabel key={r} label={r} />)}</div></td>
                        <td className="px-4 py-2.5"><StatusBadge label={u.isActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'موقوف' : 'Inactive')} tone={u.isActive ? 'success' : 'neutral'} /></td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-end">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => { setEditUser(u); setEuFullName(u.fullName); setEuPhone(u.phone ?? ''); setEuActive(u.isActive); }}
                              className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0"
                              style={{ minHeight: '30px' }}
                              title={isAr ? 'تعديل المستخدم' : 'Edit user'}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRolesUser(u);
                                setAssignRoleIds(roles.filter((r) => u.roles.includes(r.name)).map((r) => r.id));
                              }}
                              className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0"
                              style={{ minHeight: '30px' }}
                              title={isAr ? 'تعديل الأدوار' : 'Assign roles'}
                            >
                              <Shield className="h-3.5 w-3.5" />
                            </button>
                            {u.isActive && u.id !== user.id && (
                              <button
                                type="button"
                                onClick={() => void handleDeactivateUser(u.id)}
                                className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0"
                                style={{ minHeight: '30px', color: 'var(--state-danger)' }}
                                title={isAr ? 'إيقاف المستخدم' : 'Deactivate user'}
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal open={currModal} onClose={() => setCurrModal(false)} title={isAr ? 'إضافة عملة جديدة' : 'Create Currency'} maxWidth="max-w-md">
        <form onSubmit={handleCreateCurrency} className="space-y-3">
          <input className="tm-input tm-code w-full" placeholder="GBP / AED / TRY" value={cCode} onChange={(e) => setCCode(e.target.value)} required />
          <input className="tm-input w-full" placeholder={isAr ? 'اسم العملة' : 'Currency Name'} value={cName} onChange={(e) => setCName(e.target.value)} required />
          <div className="grid grid-cols-2 gap-2.5">
            <input className="tm-input w-full" placeholder={isAr ? 'الرمز (£ / د.إ)' : 'Symbol'} value={cSymbol} onChange={(e) => setCSymbol(e.target.value)} />
            <input className="tm-input tm-code w-full" type="number" min={0} max={4} placeholder="2" value={cDecimals} onChange={(e) => setCDecimals(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCurrModal(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ العملة' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editCurr)} onClose={() => setEditCurr(null)} title={isAr ? `تعديل العملة: ${editCurr?.code ?? ''}` : 'Edit Currency'} maxWidth="max-w-md">
        <form onSubmit={handleUpdateCurrency} className="space-y-3">
          <input className="tm-input w-full" placeholder={isAr ? 'اسم العملة' : 'Currency Name'} value={cName} onChange={(e) => setCName(e.target.value)} required />
          <div className="grid grid-cols-2 gap-2.5">
            <input className="tm-input w-full" placeholder={isAr ? 'الرمز' : 'Symbol'} value={cSymbol} onChange={(e) => setCSymbol(e.target.value)} />
            <input className="tm-input tm-code w-full" type="number" min={0} max={4} value={cDecimals} onChange={(e) => setCDecimals(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={cActive} onChange={(e) => setCActive(e.target.checked)} />
            <span>{isAr ? 'عملة نشطة' : 'Active'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditCurr(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editCat)} onClose={() => setEditCat(null)} title={isAr ? 'تعديل التصنيف المالي' : 'Edit Category'} maxWidth="max-w-md">
        <form onSubmit={handleUpdateCategory} className="space-y-3">
          <input className="tm-input w-full" value={eCatName} onChange={(e) => setECatName(e.target.value)} placeholder={isAr ? 'اسم التصنيف' : 'Name'} required />
          <input className="tm-input w-full" value={eCatDesc} onChange={(e) => setECatDesc(e.target.value)} placeholder={isAr ? 'الوصف' : 'Description'} />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={eCatActive} onChange={(e) => setECatActive(e.target.checked)} />
            <span>{isAr ? 'تصنيف نشط' : 'Active'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditCat(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={userModal} onClose={() => setUserModal(false)} title={isAr ? 'إضافة مستخدم جديد' : 'Create User'} maxWidth="max-w-md">
        <form onSubmit={handleCreateUser} className="space-y-3">
          <input className="tm-input w-full" placeholder={isAr ? 'الاسم الكامل *' : 'Full Name *'} value={uFullName} onChange={(e) => setUFullName(e.target.value)} required />
          <input className="tm-input tm-code w-full" placeholder={isAr ? 'اسم المستخدم *' : 'Username *'} value={uUsername} onChange={(e) => setUUsername(e.target.value)} required />
          <input className="tm-input w-full" type="password" minLength={8} placeholder={isAr ? 'كلمة المرور (8 أحرف+) *' : 'Password (8+ chars) *'} value={uPassword} onChange={(e) => setUPassword(e.target.value)} required />
          <input className="tm-input tm-code w-full" placeholder={isAr ? 'الهاتف' : 'Phone'} value={uPhone} onChange={(e) => setUPhone(e.target.value)} />
          <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'الأدوار والصلاحيات:' : 'Assign Roles:'}</div>
            {roles.map((r) => (
              <label key={r.id} className="flex cursor-pointer items-center gap-2 text-[12px]">
                <input type="checkbox" checked={uRoleIds.includes(r.id)} onChange={(e) => setURoleIds((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)))} />
                <span className="font-semibold">{r.name}</span>
                {r.description && <span style={{ color: 'var(--text-muted)' }}>— {r.description}</span>}
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUserModal(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'إنشاء الحساب' : 'Create'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editUser)} onClose={() => setEditUser(null)} title={isAr ? `تعديل المستخدم: ${editUser?.username ?? ''}` : 'Edit User'} maxWidth="max-w-md">
        <form onSubmit={handleUpdateUser} className="space-y-3">
          <input className="tm-input w-full" value={euFullName} onChange={(e) => setEuFullName(e.target.value)} placeholder={isAr ? 'الاسم الكامل' : 'Full Name'} required />
          <input className="tm-input tm-code w-full" value={euPhone} onChange={(e) => setEuPhone(e.target.value)} placeholder={isAr ? 'الهاتف' : 'Phone'} />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={euActive} onChange={(e) => setEuActive(e.target.checked)} disabled={editUser?.id === user.id} />
            <span>{isAr ? 'حساب نشط' : 'Active'}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditUser(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(rolesUser)} onClose={() => setRolesUser(null)} title={isAr ? `تعديل أدوار: ${rolesUser?.username ?? ''}` : 'Assign Roles'} maxWidth="max-w-md">
        <form onSubmit={handleAssignRoles} className="space-y-3">
          <div className="space-y-1.5">
            {roles.map((r) => (
              <label key={r.id} className="flex cursor-pointer items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={assignRoleIds.includes(r.id)}
                  onChange={(e) => setAssignRoleIds((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)))}
                />
                <span className="font-semibold">{r.name}</span>
                {r.description && <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>— {r.description}</span>}
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRolesUser(null)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ الأدوار' : 'Save Roles'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={pwdModal} onClose={() => setPwdModal(false)} title={isAr ? 'تغيير كلمة المرور' : 'Change Password'} maxWidth="max-w-md">
        <form onSubmit={handleChangePassword} className="space-y-3">
          <input className="tm-input w-full" type="password" placeholder={isAr ? 'كلمة المرور الحالية' : 'Current Password'} value={curPwd} onChange={(e) => setCurPwd(e.target.value)} required />
          <input className="tm-input w-full" type="password" minLength={8} placeholder={isAr ? 'كلمة المرور الجديدة (8 أحرف+)' : 'New Password (8+ chars)'} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPwdModal(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'تحديث كلمة المرور' : 'Update'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
