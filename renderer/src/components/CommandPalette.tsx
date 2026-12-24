import React, { useEffect, useMemo, useState } from 'react';
import {
  Search, ArrowLeftRight, Vault, Building2, Package, Users, Coins, ShieldCheck,
  LayoutDashboard, PlusCircle, Moon, Sun, EyeOff, User as UserIcon
} from 'lucide-react';
import type { AppLocale, ColorMode, CustomerDto, ExternalPartnerDto, PageKey, TransferDto } from '../types/api';

interface CommandItem {
  id: string;
  label: string;
  subtitle?: string;
  group: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  locale,
  transfers,
  customers,
  partners,
  onNavigate,
  onOpenTransfer,
  onNewTransfer,
  colorMode,
  onToggleColorMode,
  onToggleBalancesMasked
}: {
  open: boolean;
  onClose: () => void;
  locale: AppLocale;
  transfers: TransferDto[];
  customers: CustomerDto[];
  partners: ExternalPartnerDto[];
  onNavigate: (page: PageKey) => void;
  onOpenTransfer: (id: number) => void;
  onNewTransfer: () => void;
  colorMode: ColorMode;
  onToggleColorMode: () => void;
  onToggleBalancesMasked: () => void;
}) {
  const [query, setQuery] = useState('');
  const isAr = locale === 'ar';

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const baseCommands = useMemo<CommandItem[]>(() => [
    {
      id: 'new-transfer',
      label: isAr ? 'إنشاء حوالة مالية جديدة' : 'Create New Transfer',
      group: isAr ? 'إجراءات سريعة' : 'Quick Actions',
      shortcut: 'F2',
      icon: <PlusCircle className="h-4 w-4" />,
      run: () => { onNewTransfer(); onClose(); }
    },
    {
      id: 'mask-balances',
      label: isAr ? 'إخفاء / إظهار الأرصدة النقدية' : 'Toggle Balance Privacy Mask',
      group: isAr ? 'إجراءات سريعة' : 'Quick Actions',
      shortcut: 'Alt+H',
      icon: <EyeOff className="h-4 w-4" />,
      run: () => { onToggleBalancesMasked(); onClose(); }
    },
    {
      id: 'nav-dashboard',
      label: isAr ? 'لوحة الخزينة' : 'Treasury Overview',
      group: isAr ? 'الشاشات' : 'Views',
      icon: <LayoutDashboard className="h-4 w-4" />,
      run: () => { onNavigate('dashboard'); onClose(); }
    },
    {
      id: 'nav-transfers',
      label: isAr ? 'مكتب الحوالات والتسليم' : 'Transfers & Payout Desk',
      group: isAr ? 'الشاشات' : 'Views',
      shortcut: 'F3',
      icon: <ArrowLeftRight className="h-4 w-4" />,
      run: () => { onNavigate('transfers'); onClose(); }
    },
    {
      id: 'nav-cashboxes',
      label: isAr ? 'الصناديق النقدية' : 'Cashboxes & Vault',
      group: isAr ? 'الشاشات' : 'Views',
      shortcut: 'F4',
      icon: <Vault className="h-4 w-4" />,
      run: () => { onNavigate('cashboxes'); onClose(); }
    },
    {
      id: 'nav-partners',
      label: isAr ? 'الشركاء والمكاتب الخارجية' : 'External Partners',
      group: isAr ? 'الشاشات' : 'Views',
      icon: <Building2 className="h-4 w-4" />,
      run: () => { onNavigate('partners'); onClose(); }
    },
    {
      id: 'nav-shipments',
      label: isAr ? 'الشحنات والطرود' : 'Shipments',
      group: isAr ? 'الشاشات' : 'Views',
      icon: <Package className="h-4 w-4" />,
      run: () => { onNavigate('shipments'); onClose(); }
    },
    {
      id: 'nav-customers',
      label: isAr ? 'العملاء والفواتير' : 'Customers & Invoices',
      group: isAr ? 'الشاشات' : 'Views',
      icon: <Users className="h-4 w-4" />,
      run: () => { onNavigate('customers'); onClose(); }
    },
    {
      id: 'nav-reference',
      label: isAr ? 'الصرف والعملات والمستخدمون' : 'FX Rates, Currencies & Users',
      group: isAr ? 'الشاشات' : 'Views',
      icon: <Coins className="h-4 w-4" />,
      run: () => { onNavigate('reference'); onClose(); }
    },
    {
      id: 'nav-system',
      label: isAr ? 'المطابقة، التدقيق، النسخ الاحتياطي والمزامنة' : 'Audit, Backup, Reconciliation & Sync',
      group: isAr ? 'الشاشات' : 'Views',
      icon: <ShieldCheck className="h-4 w-4" />,
      run: () => { onNavigate('system'); onClose(); }
    },
    {
      id: 'toggle-dark',
      label: colorMode === 'dark'
        ? (isAr ? 'التبديل للوضع النهاري' : 'Switch to Day-Ledger Mode')
        : (isAr ? 'التبديل للوضع الليلي' : 'Switch to Night-Shift Mode'),
      group: isAr ? 'المظهر' : 'Appearance',
      icon: colorMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
      run: () => { onToggleColorMode(); onClose(); }
    }
  ], [isAr, onNewTransfer, onToggleBalancesMasked, onNavigate, colorMode, onToggleColorMode, onClose]);

  const filtered = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const matchedCmds = q
      ? baseCommands.filter((c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q))
      : baseCommands;

    if (!q) return matchedCmds;

    // Live entity jump (Linear / Mercury pattern)
    const matchedTransfers: CommandItem[] = transfers
      .filter((t) => t.transferNumber.toLowerCase().includes(q))
      .slice(0, 5)
      .map((t) => ({
        id: `tr-${t.id}`,
        label: t.transferNumber,
        subtitle: `${t.sourceAmount} → ${t.destinationAmount} · ${t.statusCode ?? ''}`,
        group: isAr ? 'حوالات' : 'Transfers',
        icon: <ArrowLeftRight className="h-4 w-4" />,
        run: () => { onOpenTransfer(t.id); onClose(); }
      }));

    const matchedCustomers: CommandItem[] = customers
      .filter((c) => c.fullName.toLowerCase().includes(q) || (c.phone ?? '').includes(q))
      .slice(0, 5)
      .map((c) => ({
        id: `cu-${c.id}`,
        label: c.fullName,
        subtitle: c.phone ?? undefined,
        group: isAr ? 'عملاء' : 'Customers',
        icon: <UserIcon className="h-4 w-4" />,
        run: () => { onNavigate('customers'); onClose(); }
      }));

    const matchedPartners: CommandItem[] = partners
      .filter((p) => p.name.toLowerCase().includes(q) || (p.city ?? '').toLowerCase().includes(q))
      .slice(0, 5)
      .map((p) => ({
        id: `pr-${p.id}`,
        label: p.name,
        subtitle: [p.city, p.country].filter(Boolean).join(' · ') || undefined,
        group: isAr ? 'شركاء' : 'Partners',
        icon: <Building2 className="h-4 w-4" />,
        run: () => { onNavigate('partners'); onClose(); }
      }));

    return [...matchedTransfers, ...matchedCustomers, ...matchedPartners, ...matchedCmds];
  }, [query, baseCommands, transfers, customers, partners, isAr, onOpenTransfer, onNavigate, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[11vh]"
      style={{ backgroundColor: 'var(--scrim-bg)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl overflow-hidden border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-control)',
          borderTop: '3px solid var(--text-primary)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-popover)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isAr ? 'اكتب رقم حوالة، اسم عميل، مكتب شريك، أو أمراً...' : 'Type transfer #, customer, partner, or command...'}
            className="w-full bg-transparent text-[14px] outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <kbd
            className="tm-code border px-1.5 py-0.5 text-[11px]"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)', borderRadius: 'var(--radius-control)' }}
          >
            ESC
          </kbd>
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {isAr ? 'لا توجد نتائج مطابقة' : 'No matching records or commands'}
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.run}
                className="flex min-h-[42px] w-full items-center justify-between px-3 py-2 text-start text-[13px] transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{ borderRadius: 'var(--radius-control)' }}
              >
                <span className="flex items-center gap-3">
                  <span style={{ color: 'var(--brand-ink)' }}>{item.icon}</span>
                  <span>
                    <span className="block font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.label}
                    </span>
                    <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {item.subtitle ? `${item.group} · ${item.subtitle}` : item.group}
                    </span>
                  </span>
                </span>
                {item.shortcut && (
                  <kbd
                    className="tm-code border px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                      borderRadius: 'var(--radius-control)'
                    }}
                  >
                    {item.shortcut}
                  </kbd>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
