import { useCallback, useEffect, useState } from 'react';
import { AppShell, type TableDensity } from './components/AppShell';
import { BrandLogo } from './components/BrandLogo';
import { CommandPalette } from './components/CommandPalette';
import { LoginView } from './components/LoginView';
import { SplashScreen } from './components/SplashScreen';
import { ToastViewport, type ToastItem } from './components/ui';
import { DashboardPage } from './pages/DashboardPage';
import { TransfersPage } from './pages/TransfersPage';
import { CashboxesPage } from './pages/CashboxesPage';
import { PartnersPage } from './pages/PartnersPage';
import { ShipmentsPage } from './pages/ShipmentsPage';
import { CustomersInvoicesPage } from './pages/CustomersInvoicesPage';
import { ReferencePage } from './pages/ReferencePage';
import { SystemPage } from './pages/SystemPage';
import { api, isElectronBridge, seedLiveDemoWorkspace } from './services/api';
import { formatApiError } from './lib/errorMessages';
import type {
  AppLocale, CashboxDto, ColorMode, CurrencyDto, CustomerDto, ExchangeRateDto,
  ExternalPartnerDto, FinancialCategoryDto, InvoiceDto, PageKey, ReconciliationReportDto,
  SessionDto, ShipmentDto, SyncStatusDto, TransferDto
} from './types/api';

function readPref<T extends string>(key: string, fallback: T, allowed: readonly T[]): T {
  try {
    const raw = window.localStorage.getItem(key) as T | null;
    if (raw && allowed.includes(raw)) return raw;
  } catch {
    /* ignore storage errors */
  }
  return fallback;
}

function writePref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore storage errors */
  }
}

const DENSITY_ORDER: readonly TableDensity[] = ['compact', 'standard', 'comfortable'];

export function App() {
  const [colorMode, setColorMode] = useState<ColorMode>(() => readPref('tm_color_mode', 'light', ['light', 'dark']));
  const [locale, setLocale] = useState<AppLocale>(() => readPref('tm_locale', 'ar', ['ar', 'en']));
  const [cvdSafe, setCvdSafe] = useState<boolean>(() => readPref('tm_cvd_safe', '0', ['0', '1']) === '1');
  const [density, setDensity] = useState<TableDensity>(() => readPref('tm_density', 'standard', DENSITY_ORDER));
  const [balancesMasked, setBalancesMasked] = useState<boolean>(() => readPref('tm_balances_masked', '0', ['0', '1']) === '1');

  const [session, setSession] = useState<SessionDto | null>(null);
  const [booting, setBooting] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const handleSplashComplete = useCallback(() => setShowSplash(false), []);
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [seeding, setSeeding] = useState(false);

  // Shared live workspace state
  const [currencies, setCurrencies] = useState<CurrencyDto[]>([]);
  const [rates, setRates] = useState<ExchangeRateDto[]>([]);
  const [categories, setCategories] = useState<FinancialCategoryDto[]>([]);
  const [cashboxes, setCashboxes] = useState<CashboxDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [partners, setPartners] = useState<ExternalPartnerDto[]>([]);
  const [transfers, setTransfers] = useState<TransferDto[]>([]);
  const [shipments, setShipments] = useState<ShipmentDto[]>([]);
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [reconcile, setReconcile] = useState<ReconciliationReportDto | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusDto | null>(null);

  // Cross-page deep-link helpers
  const [selectedTransferId, setSelectedTransferId] = useState<number | null>(null);
  const [openCreateTransferSignal, setOpenCreateTransferSignal] = useState(0);

  const pushToast = useCallback((tone: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Sync HTML attributes and persist display preferences
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('lang', locale);
    html.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    html.setAttribute('data-theme', colorMode);
    html.setAttribute('data-density', density);
    if (cvdSafe) {
      html.setAttribute('data-cvd', 'safe');
    } else {
      html.removeAttribute('data-cvd');
    }
    writePref('tm_color_mode', colorMode);
    writePref('tm_locale', locale);
    writePref('tm_cvd_safe', cvdSafe ? '1' : '0');
    writePref('tm_density', density);
    writePref('tm_balances_masked', balancesMasked ? '1' : '0');
  }, [colorMode, locale, cvdSafe, density, balancesMasked]);

  // Global physical-key shortcuts (e.code stays layout-independent under Arabic keyboards)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.code === 'F2' && session) {
        e.preventDefault();
        setActivePage('transfers');
        setOpenCreateTransferSignal((n) => n + 1);
      } else if (e.code === 'F3' && session) {
        e.preventDefault();
        setActivePage('transfers');
      } else if (e.code === 'F4' && session) {
        e.preventDefault();
        setActivePage('cashboxes');
      } else if (e.altKey && e.code === 'KeyH' && session) {
        e.preventDefault();
        setBalancesMasked((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session]);

  const refreshAll = useCallback(async () => {
    const [currs, rt, cats, cbs, custs, prts, trs, shps, invs, rec, syn] = await Promise.all([
      api.reference.listCurrencies(true).catch(() => []),
      api.reference.listExchangeRates({ pageSize: 50 }).then((r) => r.rows).catch(() => []),
      api.reference.listCategories().catch(() => []),
      api.cashboxes.list(true).catch(() => []),
      api.customers.search({ pageSize: 100, includeInactive: true }).then((r) => r.rows).catch(() => []),
      api.partners.list({ pageSize: 100, includeInactive: true }).then((r) => r.rows).catch(() => []),
      api.transfers.search({ pageSize: 100 }).then((r) => r.rows).catch(() => []),
      api.shipments.search({ pageSize: 100 }).then((r) => r.rows).catch(() => []),
      api.invoices.search({ pageSize: 100 }).then((r) => r.rows).catch(() => []),
      api.system.reconcile().catch(() => null),
      api.sync.getStatus().catch(() => null)
    ]);
    setCurrencies(currs);
    setRates(rt);
    setCategories(cats);
    setCashboxes(cbs);
    setCustomers(custs);
    setPartners(prts);
    setTransfers(trs);
    setShipments(shps);
    setInvoices(invs);
    setReconcile(rec);
    setSyncStatus(syn);
  }, []);

  useEffect(() => {
    api.auth
      .getSession()
      .then(async (s) => {
        if (s) {
          setSession(s);
          await refreshAll();
        }
      })
      .finally(() => setBooting(false));
  }, [refreshAll]);

  async function handleLoggedIn(s: SessionDto) {
    setSession(s);
    await refreshAll();
    pushToast('success', locale === 'ar' ? `أهلاً بك، ${s.user.fullName}` : `Welcome back, ${s.user.fullName}`);
  }

  async function handleLogout() {
    await api.auth.logout().catch(() => {});
    setSession(null);
  }

  async function handleSeedDemo() {
    setSeeding(true);
    try {
      await seedLiveDemoWorkspace();
      await refreshAll();
      pushToast(
        'success',
        locale === 'ar'
          ? 'تمت تعبئة البيانات التجريبية الحية داخل SQLite بنجاح'
          : 'Live demo data seeded into SQLite'
      );
    } catch (err) {
      pushToast('error', formatApiError(err, locale));
    } finally {
      setSeeding(false);
    }
  }

  function handleCycleDensity() {
    setDensity((curr) => DENSITY_ORDER[(DENSITY_ORDER.indexOf(curr) + 1) % DENSITY_ORDER.length]);
  }

  if (booting) {
    return (
      <>
        {showSplash ? (
          <SplashScreen locale={locale} onComplete={handleSplashComplete} />
        ) : (
          <div
            className="flex h-screen flex-col items-center justify-center gap-3 text-[13px]"
            style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
          >
            <BrandLogo size={36} />
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {locale === 'ar' ? 'تيتشــــر موني — جاري تهيئة الدفتر' : 'Teacher Money — Loading Ledger'}
            </span>
          </div>
        )}
      </>
    );
  }

  if (!session) {
    return (
      <>
        {showSplash && <SplashScreen locale={locale} onComplete={handleSplashComplete} />}
        <LoginView
          colorMode={colorMode}
          onToggleColorMode={() => setColorMode((m) => (m === 'light' ? 'dark' : 'light'))}
          locale={locale}
          onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
          onLoggedIn={(s) => void handleLoggedIn(s)}
        />
        <ToastViewport items={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
      </>
    );
  }

  const readyCount = transfers.filter((t) => t.statusCode === 'READY').length;

  return (
    <>
      {showSplash && <SplashScreen locale={locale} onComplete={handleSplashComplete} />}
      <AppShell
        activePage={activePage}
        onNavigate={setActivePage}
        user={session.user}
        edition={syncStatus?.edition ?? 'OFFLINE'}
        colorMode={colorMode}
        onToggleColorMode={() => setColorMode((m) => (m === 'light' ? 'dark' : 'light'))}
        cvdSafe={cvdSafe}
        onToggleCvdSafe={() => setCvdSafe((v) => !v)}
        density={density}
        onCycleDensity={handleCycleDensity}
        balancesMasked={balancesMasked}
        onToggleBalancesMasked={() => setBalancesMasked((v) => !v)}
        locale={locale}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onOpenCommand={() => setCmdOpen(true)}
        onQuickNewTransfer={() => {
          setActivePage('transfers');
          setOpenCreateTransferSignal((n) => n + 1);
        }}
        onLogout={() => void handleLogout()}
        onSeedDemo={() => void handleSeedDemo()}
        seeding={seeding}
        showSeedCta={cashboxes.length === 0 && transfers.length === 0}
        readyTransfersCount={readyCount}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            locale={locale}
            cashboxes={cashboxes}
            currencies={currencies}
            rates={rates}
            transfers={transfers}
            customers={customers}
            partners={partners}
            reconcile={reconcile}
            syncStatus={syncStatus}
            balancesMasked={balancesMasked}
            onNavigate={setActivePage}
            onOpenTransfer={(id) => {
              setSelectedTransferId(id);
              setActivePage('transfers');
            }}
            onSeedDemo={() => void handleSeedDemo()}
            seeding={seeding}
            isLiveElectron={isElectronBridge()}
          />
        )}

        {activePage === 'transfers' && (
          <TransfersPage
            locale={locale}
            transfers={transfers}
            currencies={currencies}
            customers={customers}
            partners={partners}
            cashboxes={cashboxes}
            categories={categories}
            balancesMasked={balancesMasked}
            selectedTransferId={selectedTransferId}
            openCreateSignal={openCreateTransferSignal}
            onClearSelectedTransfer={() => setSelectedTransferId(null)}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}

        {activePage === 'cashboxes' && (
          <CashboxesPage
            locale={locale}
            cashboxes={cashboxes}
            currencies={currencies}
            balancesMasked={balancesMasked}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}

        {activePage === 'partners' && (
          <PartnersPage
            locale={locale}
            partners={partners}
            currencies={currencies}
            cashboxes={cashboxes}
            balancesMasked={balancesMasked}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}

        {activePage === 'shipments' && (
          <ShipmentsPage
            locale={locale}
            shipments={shipments}
            customers={customers}
            partners={partners}
            currencies={currencies}
            transfers={transfers}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}

        {activePage === 'customers' && (
          <CustomersInvoicesPage
            locale={locale}
            customers={customers}
            invoices={invoices}
            currencies={currencies}
            transfers={transfers}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}

        {activePage === 'reference' && (
          <ReferencePage
            locale={locale}
            currencies={currencies}
            rates={rates}
            categories={categories}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}

        {activePage === 'system' && (
          <SystemPage
            locale={locale}
            reconcile={reconcile}
            syncStatus={syncStatus}
            onRefreshAll={refreshAll}
            onToast={pushToast}
          />
        )}
      </AppShell>

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        locale={locale}
        transfers={transfers}
        customers={customers}
        partners={partners}
        onNavigate={setActivePage}
        onOpenTransfer={(id) => {
          setSelectedTransferId(id);
          setActivePage('transfers');
        }}
        onNewTransfer={() => {
          setActivePage('transfers');
          setOpenCreateTransferSignal((n) => n + 1);
        }}
        colorMode={colorMode}
        onToggleColorMode={() => setColorMode((m) => (m === 'light' ? 'dark' : 'light'))}
        onToggleBalancesMasked={() => setBalancesMasked((v) => !v)}
      />

      <ToastViewport items={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
    </>
  );
}

export default App;
