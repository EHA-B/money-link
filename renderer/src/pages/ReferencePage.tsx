import React, { useEffect, useState } from 'react';
import { Coins, TrendingUp, Tag, UserCog, PlusCircle, KeyRound, AlertTriangle } from 'lucide-react';
import { EmptyState, MetaLabel, Modal, StatusBadge } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { chunkIdentifier, formatDateTime, hoursSince } from '../lib/format';
import type { AppLocale, CurrencyDto, ExchangeRateDto, FinancialCategoryDto, RoleDto, UserDto } from '../types/api';

export function ReferencePage({
  locale,
  currencies,
  rates,
  categories,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  currencies: CurrencyDto[];
  rates: ExchangeRateDto[];
  categories: FinancialCategoryDto[];
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const [tab, setTab] = useState<'fx' | 'categories' | 'users'>('fx');
  const [users, setUsers] = useState<UserDto[]>([]);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [usersForbidden, setUsersForbidden] = useState(false);

  // Forms
  const [fromCurr, setFromCurr] = useState(String(currencies[0]?.id ?? ''));
  const [toCurr, setToCurr] = useState(String(currencies[1]?.id ?? currencies[0]?.id ?? ''));
  const [rateVal, setRateVal] = useState('');

  const [currModal, setCurrModal] = useState(false);
  const [cCode, setCCode] = useState('');
  const [cName, setCName] = useState('');
  const [cSymbol, setCSymbol] = useState('');
  const [cDecimals, setCDecimals] = useState('2');

  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'REVENUE' | 'EXPENSE'>('REVENUE');

  const [userModal, setUserModal] = useState(false);
  const [uUsername, setUUsername] = useState('');
  const [uFullName, setUFullName] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRoleIds, setURoleIds] = useState<number[]>([]);

  const [pwdModal, setPwdModal] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');

  const currById = new Map(currencies.map((c) => [c.id, c]));

  useEffect(() => {
    const active = currencies.filter((c) => c.isActive);
    if (!fromCurr && active[0]) setFromCurr(String(active[0].id));
    if (!toCurr && (active[1] ?? active[0])) setToCurr(String((active[1] ?? active[0]).id));
  }, [currencies, fromCurr, toCurr]);

  useEffect(() => {
    if (tab !== 'users') return;
    setUsersForbidden(false);
    Promise.all([api.users.list(), api.users.listRoles()])
      .then(([u, r]) => {
        setUsers(u);
        setRoles(r);
        if (uRoleIds.length === 0 && r.length > 0) {
          const preferred = r.find((role) => role.name === 'CASHIER') ?? r[0];
          setURoleIds([preferred.id]);
        }
      })
      .catch(() => {
        setUsersForbidden(true);
      });
  }, [tab]);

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
        rate: rateVal
      });
      await onRefreshAll();
      setRateVal('');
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
        decimalPlaces: Number(cDecimals) || 2
      });
      await onRefreshAll();
      setCurrModal(false);
      setCCode('');
      setCName('');
      setCSymbol('');
      setCDecimals('2');
      onToast('success', isAr ? 'تمت إضافة العملة بنجاح' : 'Currency created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.reference.createCategory({ name: catName.trim(), categoryType: catType });
      await onRefreshAll();
      setCatName('');
      onToast('success', isAr ? 'تم إضافة التصنيف المالي' : 'Category added');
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
      setUsers(await api.users.list());
      setUserModal(false);
      setUUsername('');
      setUFullName('');
      setUPassword('');
      setUPhone('');
      onToast('success', isAr ? 'تم إنشاء حساب المستخدم بنجاح' : 'User created');
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.auth.changePassword({ currentPassword: curPwd, newPassword: newPwd });
      setPwdModal(false);
      setCurPwd('');
      setNewPwd('');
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
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b pb-4"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h1 className="text-[22px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
          {isAr ? 'أسعار الصرف والمستخدمون' : 'FX Rates & Users'}
        </h1>
        <button
          type="button"
          onClick={() => setPwdModal(true)}
          className="tm-btn-secondary flex items-center gap-1.5"
        >
          <KeyRound className="h-4 w-4" />
          <span>{isAr ? 'كلمة المرور' : 'Password'}</span>
        </button>
      </div>

      {/* Editorial Underline Tabs */}
      <div
        className="flex flex-wrap gap-1 border-b"
        style={{ borderColor: 'var(--border-hairline)' }}
        role="tablist"
      >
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
                <button
                  type="button"
                  onClick={() => setCurrModal(true)}
                  className="tm-btn-primary px-3 text-[12px]"
                  style={{ minHeight: '34px' }}
                >
                  {isAr ? '+ عملة جديدة' : '+ Currency'}
                </button>
              </div>
              {currencies.length === 0 ? (
                <EmptyState
                  title={isAr ? 'لا توجد عملات' : 'No currencies'}
                  description={isAr ? 'أضف أول عملة لتفعيل الصناديق والحوالات.' : 'Add a currency to enable cashboxes and transfers.'}
                />
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                  {currencies.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between py-2.5 text-[13px]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="tm-code font-bold" style={{ color: 'var(--text-primary)' }}>{c.code}</span>
                        <span style={{ color: 'var(--text-secondary)' }}>{c.name}</span>
                        <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          ({isAr ? `${c.decimalPlaces} منازل` : `${c.decimalPlaces} dec`})
                        </span>
                      </div>
                      <MetaLabel label={c.isActive ? (isAr ? 'نشطة' : 'Active') : (isAr ? 'موقوفة' : 'Inactive')} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleRecordRate} className="tm-sheet space-y-3 p-4">
              <div className="border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <h2 className="text-[14px] font-bold">{isAr ? 'تسجيل سعر صرف' : 'New FX Rate'}</h2>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1 text-[12px]">
                  <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'من عملة' : 'From'}</span>
                  <select className="tm-input w-full text-[13px]" value={fromCurr} onChange={(e) => setFromCurr(e.target.value)}>
                    {currencies.filter((c) => c.isActive).map((c) => (
                      <option key={c.id} value={c.id}>{c.code}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-[12px]">
                  <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'إلى عملة' : 'To'}</span>
                  <select className="tm-input w-full text-[13px]" value={toCurr} onChange={(e) => setToCurr(e.target.value)}>
                    {currencies.filter((c) => c.isActive).map((c) => (
                      <option key={c.id} value={c.id}>{c.code}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block space-y-1 text-[12px]">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'سعر التحويل (1 من ← إلى)' : 'Rate (1 From -> To)'}</span>
                <input
                  className="tm-input tm-code w-full"
                  type="number"
                  step="any"
                  min="0.000001"
                  placeholder="3.75"
                  value={rateVal}
                  onChange={(e) => setRateVal(e.target.value)}
                  required
                />
              </label>
              <button type="submit" className="tm-btn-primary w-full">
                {isAr ? 'اعتماد السعر في السجل التاريخي' : 'Record Rate'}
              </button>
            </form>
          </div>

          <div className="tm-sheet overflow-hidden lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="text-[14px] font-bold">{isAr ? 'السجل التاريخي لأسعار الصرف' : 'Exchange Rate History'}</h2>
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {isAr ? `${rates.length} قيد` : `${rates.length} entries`}
              </span>
            </div>
            {rates.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={isAr ? 'لا توجد أسعار صرف مسجّلة' : 'No FX rates recorded'}
                  description={isAr ? 'سجّل أول زوج عملات لتفعيل الحاسبة التلقائية في مكتب الحوالات.' : 'Record a currency pair to enable transfer conversion.'}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[13px]">
                  <thead>
                    <tr
                      className="border-b text-[12px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-surface-subtle)',
                        borderColor: 'var(--border-hairline)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الزوج' : 'Pair'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'سعر الصرف' : 'Rate'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'النوع' : 'Type'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'تاريخ السريان' : 'Effective At'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'حالة التحديث' : 'Freshness'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rates.map((r) => {
                      const ageHours = hoursSince(r.effectiveAt);
                      const isFuture = new Date(r.effectiveAt).getTime() > Date.now();
                      const isStale = !isFuture && ageHours >= 24;
                      return (
                        <tr key={r.id} className="tm-table-row">
                          <td className="px-4 py-2.5">
                            <span className="tm-code font-bold">
                              {currById.get(r.fromCurrencyId)?.code ?? `#${r.fromCurrencyId}`} → {currById.get(r.toCurrencyId)?.code ?? `#${r.toCurrencyId}`}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="tm-amount font-bold" style={{ color: 'var(--brand-ink)' }}>
                              {Number(r.rate).toLocaleString('en-US', { maximumFractionDigits: 6 })}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                            {r.rateType}
                          </td>
                          <td className="px-4 py-2.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {formatDateTime(r.effectiveAt, locale)}
                          </td>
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
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <form onSubmit={handleCreateCategory} className="tm-sheet h-fit space-y-3 p-4 lg:col-span-4">
            <h2 className="border-b pb-2.5 text-[14px] font-bold" style={{ borderColor: 'var(--border-hairline)' }}>
              {isAr ? 'إضافة تصنيف مالي جديد' : 'Add Financial Category'}
            </h2>
            <label className="block space-y-1 text-[12px]">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'اسم التصنيف' : 'Category Name'}</span>
              <input
                className="tm-input w-full"
                placeholder={isAr ? 'مثال: عمولة تسليم خارجية' : 'e.g. Delivery Commission'}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1 text-[12px]">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{isAr ? 'النوع' : 'Type'}</span>
              <select
                className="tm-input w-full"
                value={catType}
                onChange={(e) => setCatType(e.target.value as 'REVENUE' | 'EXPENSE')}
              >
                <option value="REVENUE">{isAr ? 'إيراد (REVENUE)' : 'Revenue'}</option>
                <option value="EXPENSE">{isAr ? 'مصروف (EXPENSE)' : 'Expense'}</option>
              </select>
            </label>
            <button type="submit" className="tm-btn-primary w-full">
              {isAr ? 'حفظ التصنيف' : 'Save Category'}
            </button>
          </form>

          <div className="tm-sheet overflow-hidden lg:col-span-8">
            <div className="border-b px-4 py-3 text-[14px] font-bold" style={{ borderColor: 'var(--border-hairline)' }}>
              {isAr ? 'التصنيفات المعتمدة' : 'Configured Categories'}
            </div>
            {categories.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={isAr ? 'لا توجد تصنيفات مالية' : 'No categories'}
                  description={isAr ? 'أضف تصنيفات الإيرادات والمصروفات لاستخدامها في قيود الحوالات.' : 'Add revenue and expense categories for transfer charges.'}
                />
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                {categories.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
                    <div className="min-w-0">
                      <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>{c.name}</div>
                      {c.description && (
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>{c.description}</div>
                      )}
                    </div>
                    <StatusBadge
                      label={c.categoryType === 'REVENUE' ? (isAr ? 'إيراد' : 'Revenue') : (isAr ? 'مصروف' : 'Expense')}
                      tone={c.categoryType === 'REVENUE' ? 'success' : 'warning'}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--state-warning)' }}>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {isAr ? 'ملاحظة: راجع تقرير الأمان لصلاحية USER_MANAGE.' : 'Note: see audit PDF for USER_MANAGE scope.'}
            </span>
            <button
              type="button"
              onClick={() => setUserModal(true)}
              className="tm-btn-primary flex items-center gap-1.5"
              disabled={usersForbidden}
            >
              <PlusCircle className="h-4 w-4" />
              <span>{isAr ? 'مستخدم جديد' : 'New User'}</span>
            </button>
          </div>

          {usersForbidden ? (
            <EmptyState
              title={isAr ? 'صلاحية غير كافية لعرض المستخدمين' : 'Insufficient permission'}
              description={isAr ? 'يتطلب هذا القسم صلاحية USER_MANAGE.' : 'This section requires the USER_MANAGE permission.'}
            />
          ) : (
            <div className="tm-sheet overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[13px]">
                  <thead>
                    <tr
                      className="border-b text-[12px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-surface-subtle)',
                        borderColor: 'var(--border-hairline)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الاسم الكامل' : 'Full Name'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'اسم المستخدم' : 'Username'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الأدوار' : 'Roles'}</th>
                      <th className="px-4 py-2.5 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} className="tm-table-row">
                        <td className="px-4 py-2.5 font-semibold">{u.fullName}</td>
                        <td className="px-4 py-2.5"><span className="tm-code text-[12px]">{u.username}</span></td>
                        <td className="px-4 py-2.5"><span className="tm-code text-[12px]">{chunkIdentifier(u.phone)}</span></td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap gap-2">
                            {u.roles.map((r) => <MetaLabel key={r} label={r} />)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge
                            label={u.isActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'موقوف' : 'Inactive')}
                            tone={u.isActive ? 'success' : 'neutral'}
                          />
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
            <input className="tm-input tm-code w-full" type="number" min={0} max={6} placeholder="2" value={cDecimals} onChange={(e) => setCDecimals(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCurrModal(false)} className="tm-btn-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" className="tm-btn-primary">{isAr ? 'حفظ العملة' : 'Save'}</button>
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
            <div className="text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {isAr ? 'الأدوار والصلاحيات:' : 'Assign Roles:'}
            </div>
            {roles.map((r) => (
              <label key={r.id} className="flex cursor-pointer items-center gap-2 text-[12px]">
                <input
                  type="checkbox"
                  checked={uRoleIds.includes(r.id)}
                  onChange={(e) =>
                    setURoleIds((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)))
                  }
                />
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
