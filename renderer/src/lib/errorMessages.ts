import type { AppLocale, ErrorCode } from '../types/api';

const AR_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: 'انتهت الجلسة. سجّل الدخول للمتابعة.',
  UNAUTHORIZED: 'لا تملك صلاحية تنفيذ هذه العملية. اطلب اعتماد المشرف.',
  INVALID_CREDENTIALS: 'بيانات الدخول غير مطابقة. تحقّق من اسم المستخدم وكلمة المرور.',
  ACCOUNT_LOCKED: 'تم تجميد الحساب مؤقتاً لحماية النظام بعد محاولات متكررة.',
  ACCOUNT_INACTIVE: 'هذا الحساب موقوف حالياً. راجع مدير النظام لإعادة تفعيله.',
  VALIDATION_ERROR: 'القيم المدخلة غير مكتملة أو خارج النطاق المسموح.',
  NOT_FOUND: 'السجل المطلوب غير موجود في قاعدة البيانات.',
  DUPLICATE_ENTRY: 'هذا السجل أو الرمز مسجّل مسبقاً ولا يمكن تكراره.',
  HAS_DEPENDENCIES: 'تعذّر التنفيذ لارتباط هذا السجل بقيود أو عمليات مالية أخرى.',
  DATABASE_BUSY: 'قاعدة البيانات مشغولة حالياً بمعاملة أخرى. أعد المحاولة بعد ثوانٍ.',
  DATABASE_READONLY: 'قاعدة البيانات مفتوحة للقراءة فقط في الوقت الحالي.',
  INTERNAL_ERROR: 'تعذّر إتمام الطلب نتيجة خطأ داخلي في النظام.',
  TRANSFER_NOT_FOUND: 'لم يتم العثور على الحوالة المطلوبة.',
  TRANSFER_ALREADY_DELIVERED: 'تم تسليم هذه الحوالة مسبقاً ولا يمكن صرفها مرتين.',
  INVALID_TRANSFER_STATE: 'لا يسمح مسار العمل بهذا الانتقال من الحالة الحالية للحوالة.',
  DUPLICATE_IDEMPOTENCY_KEY: 'تم منع التكرار: هذه العملية مسجّلة مسبقاً بنفس مفتاح الحماية.',
  INSUFFICIENT_CASHBOX_BALANCE: 'رصيد الصندوق المختار لا يغطي مبلغ الصرف المطلوب.',
  CASHBOX_NOT_FOUND: 'الصندوق المختار غير موجود.',
  CASHBOX_INACTIVE: 'الصندوق المختار موقوف ولا يقبل حركات مالية جديدة.',
  CURRENCY_MISMATCH: 'يجب أن تطابق عملة الصندوق عملة العملية أو حساب الشريك.',
  PARTNER_NOT_FOUND: 'الشريك أو المكتب الخارجي غير موجود أو موقوف.',
  PARTNER_ACCOUNT_NOT_FOUND: 'لا يوجد حساب مفتوح لهذا الشريك بالعملة المحددة.',
  CUSTOMER_NOT_FOUND: 'العميل غير موجود أو غير نشط.',
  CURRENCY_NOT_FOUND: 'العملة المختارة غير موجودة أو موقوفة.',
  EXCHANGE_RATE_NOT_FOUND: 'لا يوجد سعر صرف مسجّل لهذا الزوج — أدخل السعر يدوياً أو حدّث نشرة الصرف.',
  SHIPMENT_NOT_FOUND: 'الشحنة المطلوبة غير موجودة.',
  INVALID_SHIPMENT_STATE: 'الانتقال إلى هذه المرحلة غير متاح من حالة الشحنة الحالية.',
  INVOICE_NOT_FOUND: 'الفاتورة المطلوبة غير موجودة.',
  INVALID_INVOICE_STATE: 'لا يمكن تعديل هذه الفاتورة في حالتها الحالية.',
  ALREADY_REVERSED: 'تم عكس هذا القيد مسبقاً ولا يمكن عكسه مرة أخرى.',
  SYNC_DISABLED: 'المزامنة السحابية غير مفعّلة (يعمل النظام محلياً على SQLite).',
  SYNC_CONFLICT: 'يوجد تعارض مزامنة بين هذا الفرع والخادم ويتطلب قرار المشرف.',
  SYNC_FAILED: 'تعذّر الوصول لخادم المزامنة. حركاتك محفوظة محلياً بأمان.',
  INVALID_IPC_SENDER: 'تم رفض الطلب لعدم موثوقية المصدر.'
};

const EN_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: 'Session expired. Please sign in to continue.',
  UNAUTHORIZED: 'You lack permission for this operation. Request supervisor approval.',
  INVALID_CREDENTIALS: 'Invalid username or password.',
  ACCOUNT_LOCKED: 'Account temporarily locked after repeated failed attempts.',
  ACCOUNT_INACTIVE: 'This account is inactive. Contact the system administrator.',
  VALIDATION_ERROR: 'Entered values are incomplete or outside allowed limits.',
  NOT_FOUND: 'The requested record was not found.',
  DUPLICATE_ENTRY: 'A record with this unique value already exists.',
  HAS_DEPENDENCIES: 'Blocked by linked financial records.',
  DATABASE_BUSY: 'Database is busy with another transaction. Retry shortly.',
  DATABASE_READONLY: 'Database is currently read-only.',
  INTERNAL_ERROR: 'Request could not be completed due to an internal error.',
  TRANSFER_NOT_FOUND: 'Transfer not found.',
  TRANSFER_ALREADY_DELIVERED: 'This transfer has already been delivered.',
  INVALID_TRANSFER_STATE: 'State transition is not allowed from the current status.',
  DUPLICATE_IDEMPOTENCY_KEY: 'Duplicate submission prevented by idempotency key.',
  INSUFFICIENT_CASHBOX_BALANCE: 'Selected cashbox balance is insufficient for this payout.',
  CASHBOX_NOT_FOUND: 'Selected cashbox was not found.',
  CASHBOX_INACTIVE: 'Selected cashbox is inactive.',
  CURRENCY_MISMATCH: 'Cashbox currency must match the transaction currency.',
  PARTNER_NOT_FOUND: 'External partner not found or inactive.',
  PARTNER_ACCOUNT_NOT_FOUND: 'Partner currency account not found.',
  CUSTOMER_NOT_FOUND: 'Customer not found or inactive.',
  CURRENCY_NOT_FOUND: 'Currency not found or inactive.',
  EXCHANGE_RATE_NOT_FOUND: 'No recorded FX rate for this pair — enter rate manually.',
  SHIPMENT_NOT_FOUND: 'Shipment not found.',
  INVALID_SHIPMENT_STATE: 'Shipment stage transition not allowed.',
  INVOICE_NOT_FOUND: 'Invoice not found.',
  INVALID_INVOICE_STATE: 'Invoice cannot be modified in its current state.',
  ALREADY_REVERSED: 'This ledger entry has already been reversed.',
  SYNC_DISABLED: 'Cloud sync is disabled in local SQLite mode.',
  SYNC_CONFLICT: 'Sync conflict detected — supervisor review required.',
  SYNC_FAILED: 'Sync server unreachable; local records remain safe.',
  INVALID_IPC_SENDER: 'Untrusted IPC sender rejected.'
};

export class UiApiError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'UiApiError';
    this.code = code;
    this.details = details;
  }
}

export function formatApiError(err: unknown, locale: AppLocale = 'ar'): string {
  if (err instanceof UiApiError) {
    const map = locale === 'ar' ? AR_MESSAGES : EN_MESSAGES;
    const base = map[err.code] ?? err.message;
    if (err.code === 'INSUFFICIENT_CASHBOX_BALANCE' && err.details) {
      const avail = err.details.available;
      const req = err.details.required;
      if (avail !== undefined && req !== undefined) {
        return locale === 'ar'
          ? `${base} (المتاح: ${avail} · المطلوب: ${req})`
          : `${base} (Available: ${avail} · Required: ${req})`;
      }
    }
    if (err.code === 'VALIDATION_ERROR' && err.details && Array.isArray(err.details.issues)) {
      const first = err.details.issues[0] as { path?: string; message?: string } | undefined;
      if (first?.message) {
        return `${base} — ${first.path ? `${first.path}: ` : ''}${first.message}`;
      }
    }
    return base;
  }
  if (err instanceof Error) return err.message;
  return locale === 'ar' ? 'حدث خطأ غير متوقع.' : 'An unexpected error occurred.';
}
