import type { AppLocale, CashboxTransactionType, FeePaidBy, PartnerTransactionType } from '../types/api';

export function formatMoney(
  value: string | number | null | undefined,
  currencyCode?: string,
  decimals = 2,
  masked = false
): string {
  if (masked) return currencyCode ? `••••• ${currencyCode}` : '•••••';
  const num = Number(value ?? 0);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
      })
    : String(value ?? '0.00');
  return currencyCode ? `${formatted} ${currencyCode}` : formatted;
}

export function formatSignedMoney(
  value: string | number | null | undefined,
  direction: 'IN' | 'OUT',
  currencyCode?: string,
  decimals = 2,
  masked = false
): string {
  if (masked) return formatMoney(value, currencyCode, decimals, true);
  const sign = direction === 'IN' ? '+' : '−';
  return `${sign}${formatMoney(value, currencyCode, decimals, false)}`;
}

export function formatDateTime(iso: string | null | undefined, locale: AppLocale = 'ar'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(d);
}

export function hoursSince(iso: string | null | undefined): number {
  if (!iso) return 9999;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 9999;
  return Math.max(0, (Date.now() - t) / 3600000);
}

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${rand}`;
}

export function maskNationalId(id: string | null | undefined): string {
  if (!id) return '—';
  if (id.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, Math.max(4, id.length - 4)))}${id.slice(-4)}`;
}

/**
 * Chunk long numeric strings (National IDs, phones) into 3-4 digit visual groups
 * to prevent transposition and out-by-X errors (psy-1 research).
 */
export function chunkIdentifier(raw: string | null | undefined): string {
  if (!raw) return '—';
  const clean = raw.replace(/\s+/g, '');
  if (clean.length <= 5) return clean;
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * Arabic magnitude/word echo for amounts >= 1,000 to prevent extra-zero teller slips (psy-1).
 */
export function formatArabicMagnitudeEcho(raw: string | number, currencyName?: string): string | null {
  const n = Math.floor(Math.abs(Number(raw || 0)));
  if (!Number.isFinite(n) || n < 1000) return null;

  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;
  const parts: string[] = [];

  if (millions > 0) {
    if (millions === 1) parts.push('مليون');
    else if (millions === 2) parts.push('مليونان');
    else if (millions <= 10) parts.push(`${millions} ملايين`);
    else parts.push(`${millions} مليون`);
  }
  if (thousands > 0) {
    if (thousands === 1) parts.push('ألف');
    else if (thousands === 2) parts.push('ألفان');
    else if (thousands <= 10) parts.push(`${thousands} آلاف`);
    else parts.push(`${thousands} ألف`);
  }
  if (rest > 0) {
    parts.push(`${rest}`);
  }
  const unit = currencyName ? ` ${currencyName}` : '';
  return `${parts.join(' و')}${unit}`;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const escape = (cell: string | number | null | undefined) => {
    const s = String(cell ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  // UTF-8 BOM ensures Arabic opens cleanly in Microsoft Excel on Windows
  const csv = '\uFEFF' + [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type SemanticTone = 'success' | 'warning' | 'info' | 'danger' | 'neutral';

export interface StatusMeta {
  ar: string;
  en: string;
  tone: SemanticTone;
}

export const TRANSFER_STATUS_META: Record<string, StatusMeta> = {
  PENDING: { ar: 'قيد الانتظار', en: 'Pending', tone: 'warning' },
  PROCESSING: { ar: 'قيد المعالجة', en: 'Processing', tone: 'warning' },
  READY: { ar: 'جاهز للتسليم', en: 'Ready for Payout', tone: 'info' },
  DELIVERED: { ar: 'تم التسليم', en: 'Delivered', tone: 'success' },
  CANCELLED: { ar: 'ملغاة', en: 'Cancelled', tone: 'danger' },
  RETURNED: { ar: 'مرتجعة', en: 'Returned', tone: 'neutral' }
};

export const SHIPMENT_STATUS_META: Record<string, StatusMeta> = {
  REGISTERED: { ar: 'مسجّلة', en: 'Registered', tone: 'neutral' },
  RECEIVED: { ar: 'مُستلمة بالمكتب', en: 'Received', tone: 'info' },
  IN_TRANSIT: { ar: 'في الطريق', en: 'In Transit', tone: 'warning' },
  ARRIVED: { ar: 'وصلت للوجهة', en: 'Arrived', tone: 'info' },
  READY_FOR_DELIVERY: { ar: 'جاهزة للتسليم', en: 'Ready for Pickup', tone: 'info' },
  DELIVERED: { ar: 'تم التسليم', en: 'Delivered', tone: 'success' },
  CANCELLED: { ar: 'ملغاة', en: 'Cancelled', tone: 'danger' },
  RETURNED: { ar: 'مرتجعة', en: 'Returned', tone: 'neutral' },
  LOST: { ar: 'مفقودة', en: 'Lost', tone: 'danger' }
};

export const SHIPMENT_NEXT_STATES: Record<string, string[]> = {
  REGISTERED: ['RECEIVED', 'CANCELLED'],
  RECEIVED: ['IN_TRANSIT', 'READY_FOR_DELIVERY', 'CANCELLED', 'RETURNED'],
  IN_TRANSIT: ['ARRIVED', 'RETURNED', 'LOST'],
  ARRIVED: ['READY_FOR_DELIVERY', 'RETURNED', 'LOST'],
  READY_FOR_DELIVERY: ['DELIVERED', 'RETURNED', 'CANCELLED', 'LOST'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: [],
  LOST: ['RECEIVED', 'ARRIVED']
};

export const CASHBOX_TX_LABELS: Record<CashboxTransactionType, { ar: string; en: string }> = {
  OPENING_BALANCE: { ar: 'رصيد افتتاحي', en: 'Opening Balance' },
  TRANSFER_IN: { ar: 'وارد حوالة', en: 'Transfer In' },
  TRANSFER_OUT: { ar: 'صرف حوالة', en: 'Transfer Out' },
  EXPENSE: { ar: 'مصروف', en: 'Expense' },
  REVENUE: { ar: 'إيراد', en: 'Revenue' },
  PARTNER_IN: { ar: 'مقبوض من شريك', en: 'Partner Receipt' },
  PARTNER_OUT: { ar: 'مدفوع لشريك', en: 'Partner Payout' },
  ADJUSTMENT: { ar: 'تسوية يدوية', en: 'Adjustment' },
  REVERSAL: { ar: 'قيد عكسي', en: 'Reversal' }
};

export const PARTNER_TX_LABELS: Record<PartnerTransactionType, { ar: string; en: string }> = {
  OPENING_BALANCE: { ar: 'رصيد افتتاحي', en: 'Opening Balance' },
  RECEIVED_FROM_PARTNER: { ar: 'وارد من الشريك', en: 'Received from Partner' },
  SENT_TO_PARTNER: { ar: 'مُرسل للشريك', en: 'Sent to Partner' },
  EXPENSE: { ar: 'مصروف / عمولة', en: 'Expense / Commission' },
  REVENUE: { ar: 'إيراد', en: 'Revenue' },
  ADJUSTMENT: { ar: 'تسوية رصيد', en: 'Adjustment' },
  REVERSAL: { ar: 'قيد عكسي', en: 'Reversal' }
};

export const FEE_PAID_BY_LABELS: Record<FeePaidBy, { ar: string; en: string }> = {
  PARTNER: { ar: 'على الشريك', en: 'Partner' },
  RECEIVER: { ar: 'على المستلم', en: 'Receiver' },
  SENDER: { ar: 'على المرسل', en: 'Sender' },
  CENTER: { ar: 'على المركز', en: 'Center' }
};
