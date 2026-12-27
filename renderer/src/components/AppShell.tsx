import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, ArrowLeftRight, Vault, Building2, Package, Users, Coins, ShieldCheck,
  Search, PlusCircle, Sun, Moon, LogOut, Eye, EyeOff, Database, WifiOff, Cloud, Globe2,
  Rows3, Contrast, SlidersHorizontal, Bell, KeyRound
} from 'lucide-react';
import { BrandLockup } from './BrandLogo';
import { isElectronBridge } from '../services/api';
import type { AppEdition, AppLocale, ColorMode, PageKey, UserDto } from '../types/api';

export type TableDensity = 'compact' | 'standard' | 'comfortable';

interface NavGroup {
  titleAr: string;
  titleEn: string;
  items: Array<{
    key: PageKey;
    labelAr: string;
    labelEn: string;
    icon: React.ReactNode;
    badge?: number;
    requiresAnyPerm?: string[];
  }>;
}

export function AppShell({
  activePage,
  onNavigate,
  user,
  edition,
  colorMode,
  onToggleColorMode,
  cvdSafe,
  onToggleCvdSafe,
  density,
  onCycleDensity,
  balancesMasked,
  onToggleBalancesMasked,
  locale,
  onToggleLocale,
  onOpenCommand,
  onOpenChangePassword,
  unreadNotificationsCount = 0,
  onQuickNewTransfer,
  onLogout,
  onSeedDemo,
  seeding,
  showSeedCta,
  readyTransfersCount,
  children
}: {
  activePage: PageKey;
  onNavigate: (p: PageKey) => void;
  user: UserDto;
  edition: AppEdition;
  colorMode: ColorMode;
  onToggleColorMode: () => void;
  cvdSafe: boolean;
  onToggleCvdSafe: () => void;
  density: TableDensity;
  onCycleDensity: () => void;
  balancesMasked: boolean;
  onToggleBalancesMasked: () => void;
  locale: AppLocale;
  onToggleLocale: () => void;
  onOpenCommand: () => void;
  onOpenChangePassword: () => void;
  unreadNotificationsCount?: number;
  onQuickNewTransfer: () => void;
  onLogout: () => void;
  onSeedDemo: () => void;
  seeding: boolean;
  showSeedCta: boolean;
  readyTransfersCount: number;
  children: React.ReactNode;
}) {
  const isAr = locale === 'ar';
  const liveBridge = isElectronBridge();
  const perms = new Set(user.permissions ?? []);
  const isAdmin = user.roles.includes('ADMIN');
  const [prefsOpen, setPrefsOpen] = useState(false);
  const prefsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!prefsOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (prefsRef.current && !prefsRef.current.contains(e.target as Node)) setPrefsOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') setPrefsOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [prefsOpen]);

  const canSee = (required?: string[]) => {
    if (!required || required.length === 0 || isAdmin) return true;
    return required.some((p) => perms.has(p));
  };

  const groups: NavGroup[] = [
    {
      titleAr: 'العمليات',
      titleEn: 'Operations',
      items: [
        { key: 'dashboard', labelAr: 'الرئيسية', labelEn: 'Overview', icon: <LayoutDashboard className="h-[17px] w-[17px]" strokeWidth={1.75} /> },
        { key: 'transfers', labelAr: 'الحوالات', labelEn: 'Transfers', icon: <ArrowLeftRight className="h-[17px] w-[17px]" strokeWidth={1.75} />, badge: readyTransfersCount || undefined, requiresAnyPerm: ['TRANSFER_VIEW', 'TRANSFER_CREATE', 'TRANSFER_EDIT', 'TRANSFER_DELIVER', 'TRANSFER_CANCEL'] },
        { key: 'shipments', labelAr: 'الشحنات', labelEn: 'Shipments', icon: <Package className="h-[17px] w-[17px]" strokeWidth={1.75} />, requiresAnyPerm: ['SHIPMENT_VIEW', 'SHIPMENT_MANAGE'] }
      ]
    },
    {
      titleAr: 'المالية',
      titleEn: 'Treasury',
      items: [
        { key: 'cashboxes', labelAr: 'الصناديق', labelEn: 'Cashboxes', icon: <Vault className="h-[17px] w-[17px]" strokeWidth={1.75} />, requiresAnyPerm: ['CASHBOX_VIEW'] },
        { key: 'partners', labelAr: 'الشركاء', labelEn: 'Partners', icon: <Building2 className="h-[17px] w-[17px]" strokeWidth={1.75} />, requiresAnyPerm: ['PARTNER_VIEW'] },
        { key: 'customers', labelAr: 'العملاء والفواتير', labelEn: 'Customers', icon: <Users className="h-[17px] w-[17px]" strokeWidth={1.75} />, requiresAnyPerm: ['CUSTOMER_VIEW', 'CUSTOMER_CREATE', 'CUSTOMER_EDIT', 'INVOICE_VIEW', 'INVOICE_MANAGE'] }
      ]
    },
    {
      titleAr: 'النظام',
      titleEn: 'Admin',
      items: [
        { key: 'reference', labelAr: 'أسعار الصرف', labelEn: 'FX & Users', icon: <Coins className="h-[17px] w-[17px]" strokeWidth={1.75} />, requiresAnyPerm: ['EXCHANGE_RATE_MANAGE', 'SETTINGS_MANAGE', 'USER_MANAGE'] },
        { key: 'system', labelAr: 'الأمان والمزامنة', labelEn: 'System', icon: <ShieldCheck className="h-[17px] w-[17px]" strokeWidth={1.75} />, requiresAnyPerm: ['REPORT_VIEW', 'AUDIT_VIEW', 'BACKUP_MANAGE', 'SYNC_MANAGE', 'SETTINGS_MANAGE'] }
      ]
    }
  ];

  const densityLabel =
    density === 'compact'
      ? (isAr ? 'كثيف' : 'Compact')
      : density === 'comfortable'
        ? (isAr ? 'مريح' : 'Comfort')
        : (isAr ? 'قياسي' : 'Standard');

  return (
    <div className="flex h-screen overflow-hidden" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      {/* Quiet Tonal Warm-Linen Rail */}
      <aside
        className="flex w-[228px] shrink-0 flex-col border-e"
        style={{ backgroundColor: 'var(--bg-rail)', borderColor: 'var(--border-hairline)' }}
      >
        <div
          className="flex h-[74px] items-center border-b px-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <BrandLockup size={36} />
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4" aria-label={isAr ? 'القائمة الرئيسية' : 'Main Navigation'}>
          {groups.map((g, gi) => {
            const visibleItems = g.items.filter((it) => canSee(it.requiresAnyPerm));
            if (visibleItems.length === 0) return null;
            return (
              <div key={gi}>
                <div
                  className="mb-1.5 px-2.5 text-[12px] font-medium"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {isAr ? g.titleAr : g.titleEn}
                </div>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const active = activePage === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => onNavigate(item.key)}
                        aria-current={active ? 'page' : undefined}
                        className="flex min-h-[40px] w-full items-center justify-between border px-2.5 text-[13.5px] transition-colors"
                        style={{
                          borderRadius: 'var(--radius-control)',
                          backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                          borderColor: active ? 'var(--border-control)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                          fontWeight: active ? 600 : 500
                        }}
                      >
                        <span className="flex items-center gap-2.5">
                          <span style={{ color: active ? 'var(--brand-ink)' : 'var(--text-muted)' }}>
                            {item.icon}
                          </span>
                          <span>{isAr ? item.labelAr : item.labelEn}</span>
                        </span>
                        {item.badge !== undefined && (
                          <span
                            className="tm-code px-1.5 py-0.5 text-[12px] font-semibold leading-none"
                            style={{
                              borderRadius: 'var(--radius-control)',
                              backgroundColor: 'var(--badge-pill-bg)',
                              color: 'var(--badge-pill-fg)'
                            }}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Bottom Status, Compact Display Preferences Popover & Operator Profile */}
        <div className="relative border-t p-3" style={{ borderColor: 'var(--border-hairline)' }} ref={prefsRef}>
          {prefsOpen && (
            <div
              className="absolute bottom-[calc(100%+6px)] inset-x-3 z-40 border p-2.5 text-[12px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-control)',
                borderRadius: 'var(--radius-panel)',
                boxShadow: 'var(--shadow-popover)'
              }}
            >
              <div className="mb-2 border-b pb-1.5 text-[12px] font-semibold" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                {isAr ? 'تفضيلات العرض' : 'Display Settings'}
              </div>
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={onToggleColorMode}
                  className="flex min-h-[34px] w-full items-center justify-between px-2 hover:bg-[var(--bg-surface-hover)]"
                  style={{ borderRadius: 'var(--radius-control)' }}
                >
                  <span className="flex items-center gap-2">
                    {colorMode === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                    <span>{isAr ? 'المظهر' : 'Theme'}</span>
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>{colorMode === 'dark' ? (isAr ? 'ليلي' : 'Dark') : (isAr ? 'نهاري' : 'Light')}</span>
                </button>
                <button
                  type="button"
                  onClick={onCycleDensity}
                  className="flex min-h-[34px] w-full items-center justify-between px-2 hover:bg-[var(--bg-surface-hover)]"
                  style={{ borderRadius: 'var(--radius-control)' }}
                >
                  <span className="flex items-center gap-2">
                    <Rows3 className="h-3.5 w-3.5" />
                    <span>{isAr ? 'كثافة الجداول' : 'Density'}</span>
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>{densityLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleCvdSafe}
                  className="flex min-h-[34px] w-full items-center justify-between px-2 hover:bg-[var(--bg-surface-hover)]"
                  style={{ borderRadius: 'var(--radius-control)' }}
                >
                  <span className="flex items-center gap-2">
                    <Contrast className="h-3.5 w-3.5" />
                    <span>{isAr ? 'تباين الألوان' : 'Colorblind Safe'}</span>
                  </span>
                  <span style={{ color: cvdSafe ? 'var(--brand-ink)' : 'var(--text-muted)' }}>{cvdSafe ? (isAr ? 'مفعّل' : 'On') : (isAr ? 'إيقاف' : 'Off')}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleLocale}
                  className="flex min-h-[34px] w-full items-center justify-between px-2 hover:bg-[var(--bg-surface-hover)]"
                  style={{ borderRadius: 'var(--radius-control)' }}
                >
                  <span className="flex items-center gap-2">
                    <Globe2 className="h-3.5 w-3.5" />
                    <span>{isAr ? 'اللغة' : 'Language'}</span>
                  </span>
                  <span className="tm-code" style={{ color: 'var(--text-muted)' }}>{isAr ? 'العربية' : 'EN'}</span>
                </button>
                <div className="my-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
                <button
                  type="button"
                  onClick={() => { setPrefsOpen(false); onOpenChangePassword(); }}
                  className="flex min-h-[34px] w-full items-center gap-2 px-2 hover:bg-[var(--bg-surface-hover)]"
                  style={{ borderRadius: 'var(--radius-control)' }}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{isAr ? 'تغيير كلمة المرور' : 'Change Password'}</span>
                </button>
              </div>
            </div>
          )}

          <div
            className="mb-2.5 flex items-center justify-between px-1 text-[12px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="flex items-center gap-1.5">
              {edition === 'ONLINE_SYNC' ? (
                <Cloud className="h-3.5 w-3.5" style={{ color: 'var(--state-info)' }} />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span>
                {edition === 'ONLINE_SYNC'
                  ? (isAr ? 'سحابي' : 'Sync')
                  : (isAr ? 'محلي' : 'Local')}
              </span>
            </span>
            <span className="tm-code text-[11px]">{liveBridge ? 'SQLite' : 'DEMO'}</span>
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {user.fullName}
              </div>
              <div className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {user.roles[0] ?? 'USER'}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setPrefsOpen((v) => !v)}
                className="flex h-8 w-8 items-center justify-center border transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{
                  borderColor: prefsOpen ? 'var(--brand-fill)' : 'var(--border-hairline)',
                  borderRadius: 'var(--radius-control)',
                  color: prefsOpen ? 'var(--brand-ink)' : 'var(--text-secondary)'
                }}
                title={isAr ? 'المظهر وإعدادات العرض' : 'Display Settings'}
                aria-label={isAr ? 'المظهر وإعدادات العرض' : 'Display Settings'}
                aria-expanded={prefsOpen}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="flex h-8 w-8 items-center justify-center border transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  borderRadius: 'var(--radius-control)',
                  color: 'var(--text-secondary)'
                }}
                title={isAr ? 'تسجيل الخروج' : 'Sign Out'}
                aria-label={isAr ? 'تسجيل الخروج' : 'Sign Out'}
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimal 3-control teller bar (Search · Mask · Primary CTA) */}
        <header
          className="flex h-[58px] shrink-0 items-center justify-between gap-3 border-b px-6"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={onOpenCommand}
            className="flex h-[36px] min-w-[200px] max-w-sm flex-1 items-center justify-between border px-3 text-[13px] transition-colors hover:bg-[var(--bg-surface-subtle)]"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              borderColor: 'var(--border-hairline)',
              borderRadius: 'var(--radius-control)',
              color: 'var(--text-muted)'
            }}
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{isAr ? 'بحث سريع...' : 'Quick search...'}</span>
            </span>
            <kbd
              className="tm-code shrink-0 border px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
                borderRadius: 'var(--radius-control)',
                color: 'var(--text-secondary)'
              }}
            >
              Ctrl+K
            </kbd>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('system')}
              className="tm-btn-secondary relative flex h-[36px] w-[36px] items-center justify-center px-0"
              style={{ minHeight: '36px' }}
              title={isAr ? 'الإشعارات' : 'Notifications'}
              aria-label={isAr ? 'الإشعارات' : 'Notifications'}
            >
              <Bell className="h-4 w-4" />
              {unreadNotificationsCount > 0 && (
                <span
                  className="tm-code absolute -top-1 -end-1 flex h-[17px] min-w-[17px] items-center justify-center px-1 text-[10px] font-bold leading-none"
                  style={{
                    borderRadius: 'var(--radius-control)',
                    backgroundColor: 'var(--danger-fill)',
                    color: '#FFFFFF'
                  }}
                >
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleBalancesMasked}
              className="tm-btn-secondary flex h-[36px] items-center gap-1.5 px-2.5 text-[12px]"
              style={{ minHeight: '36px' }}
              title={isAr ? 'إخفاء / إظهار الأرصدة (Alt+H)' : 'Mask Balances (Alt+H)'}
              aria-pressed={balancesMasked}
            >
              {balancesMasked ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{balancesMasked ? (isAr ? 'إظهار' : 'Show') : (isAr ? 'إخفاء' : 'Hide')}</span>
            </button>

            {showSeedCta && liveBridge && (
              <button
                type="button"
                disabled={seeding}
                onClick={onSeedDemo}
                className="tm-btn-secondary flex h-[36px] items-center gap-1.5 px-3 text-[12px]"
                style={{ minHeight: '36px', borderColor: 'var(--accent-seal)', color: 'var(--accent-text)' }}
              >
                <Database className="h-3.5 w-3.5" />
                <span>{seeding ? (isAr ? 'جارٍ التهيئة...' : 'Seeding...') : (isAr ? 'بيانات تجريبية' : 'Seed DB')}</span>
              </button>
            )}

            {canSee(['TRANSFER_CREATE']) && activePage !== 'transfers' && (
              <button
                type="button"
                onClick={onQuickNewTransfer}
                className="tm-btn-primary flex h-[36px] items-center gap-1.5 px-3.5 text-[13px]"
                style={{ minHeight: '36px' }}
              >
                <PlusCircle className="h-4 w-4" />
                <span>{isAr ? 'حوالة جديدة' : 'New Transfer'}</span>
                <kbd className="tm-code px-1 text-[11px] opacity-80">F2</kbd>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-6 py-6">{children}</main>
      </div>
    </div>
  );
}
