import { UiApiError } from '../lib/errorMessages';
import { makeIdempotencyKey } from '../lib/format';
import type {
  AuditLogDto,
  BackupResultDto,
  BackupVerificationResultDto,
  CashboxDto,
  CashboxStatementDto,
  CashboxTransactionDto,
  CurrencyDto,
  CustomerDto,
  DashboardSummaryDto,
  ExchangeRateDto,
  ExternalPartnerDto,
  FinancialCategoryDto,
  InvoiceDto,
  IpcResponse,
  NotificationDto,
  PaginatedResult,
  PartnerAccountDto,
  PartnerAccountTransactionDto,
  PartnerFeeRuleDto,
  PartnerStatementDto,
  ReconciliationReportDto,
  RestoreBackupResultDto,
  RoleDto,
  SessionDto,
  ShipmentDetailDto,
  ShipmentDto,
  StatusDto,
  SyncConflictDto,
  SyncPullResultDto,
  SyncPushResultDto,
  SyncStatusDto,
  TransferChargeDto,
  TransferDetailDto,
  TransferDto,
  UserDto
} from '../types/api';

export function isElectronBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.api);
}

async function unwrap<T>(promise: Promise<IpcResponse<T>>): Promise<T> {
  const res = await promise;
  if (!res.success) {
    throw new UiApiError(res.error.code, res.error.message, res.error.details);
  }
  return res.data;
}

/* ==========================================================================
   Rich In-Memory Browser Preview Fallback (ONLY used when opened in Chrome
   outside Electron; inside Electron, 100% of calls hit real SQLite IPC!)
   ========================================================================== */
function createBrowserPreviewMock() {
  const now = new Date();
  const ago = (mins: number) => new Date(now.getTime() - mins * 60000).toISOString();

  const roles: RoleDto[] = [
    { id: 1, name: 'ADMIN', description: 'مدير النظام الكامل', createdAt: ago(10000) },
    { id: 2, name: 'CASHIER', description: 'موظف الشباك والصندوق', createdAt: ago(10000) },
    { id: 3, name: 'VIEWER', description: 'مشاهدة وتقارير فقط', createdAt: ago(10000) }
  ];

  const users: UserDto[] = [
    {
      id: 1,
      uuid: 'u-admin-1',
      username: 'admin',
      fullName: 'أحمد العتيبي — المدير العام',
      phone: '+966 50 482 1100',
      isActive: true,
      createdAt: ago(10000),
      updatedAt: ago(60),
      roles: ['ADMIN'],
      permissions: [
        'TRANSFER_CREATE', 'TRANSFER_EDIT', 'TRANSFER_CANCEL', 'TRANSFER_DELIVER',
        'CUSTOMER_CREATE', 'CUSTOMER_EDIT', 'PARTNER_VIEW', 'PARTNER_BALANCE_VIEW',
        'PARTNER_MANAGE', 'CASHBOX_VIEW', 'CASHBOX_TRANSACTION_CREATE', 'EXPENSE_CREATE',
        'REVENUE_CREATE', 'REPORT_VIEW', 'USER_MANAGE', 'SETTINGS_MANAGE',
        'SHIPMENT_MANAGE', 'INVOICE_MANAGE', 'EXCHANGE_RATE_MANAGE', 'SYNC_MANAGE',
        'BACKUP_MANAGE', 'AUDIT_VIEW'
      ]
    },
    {
      id: 2,
      uuid: 'u-cashier-2',
      username: 'sara.teller',
      fullName: 'سارة المنصور — صرّافة الشباك',
      phone: '+966 55 219 4480',
      isActive: true,
      createdAt: ago(5000),
      updatedAt: ago(120),
      roles: ['CASHIER'],
      permissions: ['TRANSFER_CREATE', 'TRANSFER_DELIVER', 'CASHBOX_VIEW', 'CUSTOMER_CREATE']
    }
  ];

  let session: SessionDto | null = { user: users[0], authenticatedAt: ago(30) };

  const currencies: CurrencyDto[] = [
    { id: 1, uuid: 'c-1', code: 'USD', name: 'دولار أمريكي', symbol: '$', decimalPlaces: 2, isActive: true, createdAt: ago(9000) },
    { id: 2, uuid: 'c-2', code: 'SAR', name: 'ريال سعودي', symbol: 'SAR', decimalPlaces: 2, isActive: true, createdAt: ago(9000) },
    { id: 3, uuid: 'c-3', code: 'EUR', name: 'يورو أوروبي', symbol: '€', decimalPlaces: 2, isActive: true, createdAt: ago(9000) },
    { id: 4, uuid: 'c-4', code: 'YER', name: 'ريال يمني', symbol: 'YER', decimalPlaces: 2, isActive: true, createdAt: ago(9000) }
  ];

  const rates: ExchangeRateDto[] = [
    { id: 1, uuid: 'r-1', fromCurrencyId: 1, toCurrencyId: 2, rate: '3.75000000', rateType: 'STANDARD', effectiveAt: ago(180), createdBy: 1, createdAt: ago(180) },
    { id: 2, uuid: 'r-2', fromCurrencyId: 2, toCurrencyId: 1, rate: '0.26666667', rateType: 'STANDARD', effectiveAt: ago(180), createdBy: 1, createdAt: ago(180) },
    { id: 3, uuid: 'r-3', fromCurrencyId: 1, toCurrencyId: 4, rate: '535.00000000', rateType: 'STANDARD', effectiveAt: ago(120), createdBy: 1, createdAt: ago(120) },
    { id: 4, uuid: 'r-4', fromCurrencyId: 2, toCurrencyId: 4, rate: '142.65000000', rateType: 'STANDARD', effectiveAt: ago(90), createdBy: 1, createdAt: ago(90) },
    { id: 5, uuid: 'r-5', fromCurrencyId: 3, toCurrencyId: 1, rate: '1.08400000', rateType: 'STANDARD', effectiveAt: ago(60), createdBy: 1, createdAt: ago(60) }
  ];

  const categories: FinancialCategoryDto[] = [
    { id: 1, uuid: 'cat-1', name: 'عمولة تحويل فوري', categoryType: 'REVENUE', description: 'عمولات إرسال الحوالات', isActive: true },
    { id: 2, uuid: 'cat-2', name: 'عمولة وكيل خارجي', categoryType: 'EXPENSE', description: 'نصيب المكتب الموزع', isActive: true },
    { id: 3, uuid: 'cat-3', name: 'مصاريف تشغيلية للمكتب', categoryType: 'EXPENSE', description: 'اتصالات وطباعة وتشغيل', isActive: true }
  ];

  const customers: CustomerDto[] = [
    { id: 1, uuid: 'cu-1', fullName: 'خالد بن سعيد الحربي', phone: '+966 55 812 3409', nationalId: '1088459201', address: 'الرياض — حي العليا', notes: 'عميل دائم VIP', isActive: true, createdAt: ago(4000), updatedAt: ago(100) },
    { id: 2, uuid: 'cu-2', fullName: 'محمد عبدالله الشامي', phone: '+967 77 451 2201', nationalId: '0109234811', address: 'صنعاء — شارع حدة', notes: null, isActive: true, createdAt: ago(3800), updatedAt: ago(100) },
    { id: 3, uuid: 'cu-3', fullName: 'ندى محمود الدمشقي', phone: '+971 50 901 7742', nationalId: '78419904412', address: 'دبي — ديرة', notes: 'تستلم حوالات شهرية', isActive: true, createdAt: ago(3500), updatedAt: ago(90) },
    { id: 4, uuid: 'cu-4', fullName: 'طارق فهد القحطاني', phone: '+966 54 330 8821', nationalId: '1044129903', address: 'جدة — الحمراء', notes: null, isActive: true, createdAt: ago(3000), updatedAt: ago(80) },
    { id: 5, uuid: 'cu-5', fullName: 'سالم عوض باوزير', phone: '+967 71 229 0084', nationalId: '0412883100', address: 'عدن — كريتر', notes: null, isActive: true, createdAt: ago(2500), updatedAt: ago(70) }
  ];

  const cashboxes: CashboxDto[] = [
    { id: 1, uuid: 'cb-1', name: 'الصندوق الرئيسي — دولار', currencyId: 1, currencyCode: 'USD', openingBalance: '25000.00', currentBalance: '34850.00', isActive: true, createdAt: ago(8000) },
    { id: 2, uuid: 'cb-2', name: 'صندوق الشباك — ريال سعودي', currencyId: 2, currencyCode: 'SAR', openingBalance: '80000.00', currentBalance: '112450.00', isActive: true, createdAt: ago(8000) },
    { id: 3, uuid: 'cb-3', name: 'خزينة اليورو', currencyId: 3, currencyCode: 'EUR', openingBalance: '12000.00', currentBalance: '14620.00', isActive: true, createdAt: ago(7500) },
    { id: 4, uuid: 'cb-4', name: 'صندوق الصرف — ريال يمني', currencyId: 4, currencyCode: 'YER', openingBalance: '4500000.00', currentBalance: '6185000.00', isActive: true, createdAt: ago(7500) }
  ];

  const cashboxTxs: CashboxTransactionDto[] = [
    { id: 1, uuid: 'ct-1', cashboxId: 1, transferId: null, chargeId: null, partnerId: null, transactionType: 'OPENING_BALANCE', direction: 'IN', amount: '25000.00', description: 'رصيد افتتاحي للخزينة', reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: ago(8000), runningBalance: '25000.00' },
    { id: 2, uuid: 'ct-2', cashboxId: 1, transferId: 1, chargeId: null, partnerId: null, transactionType: 'TRANSFER_IN', direction: 'IN', amount: '2500.00', description: 'وارد حوالة TR-2026-84102', reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: ago(210), runningBalance: '27500.00' },
    { id: 3, uuid: 'ct-3', cashboxId: 1, transferId: null, chargeId: null, partnerId: 1, transactionType: 'PARTNER_IN', direction: 'IN', amount: '8500.00', description: 'تسوية نقدية من مكتب النخبة — دبي', reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: ago(130), runningBalance: '36000.00' },
    { id: 4, uuid: 'ct-4', cashboxId: 1, transferId: 3, chargeId: null, partnerId: null, transactionType: 'TRANSFER_OUT', direction: 'OUT', amount: '1150.00', description: 'تسليم حوالة TR-2026-84098', reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: ago(45), runningBalance: '34850.00' }
  ];

  const partners: ExternalPartnerDto[] = [
    { id: 1, uuid: 'p-1', name: 'مكتب النخبة للصرافة — دبي', partnerType: 'OFFICE', phone: '+971 4 228 9100', country: 'الإمارات', city: 'دبي', address: 'سوق الذهب — ديرة', notes: 'تسوية أسبوعية', isActive: true, createdAt: ago(7000), updatedAt: ago(200) },
    { id: 2, uuid: 'p-2', name: 'شبكة الوفاق للحوالات — عدن', partnerType: 'AGENT', phone: '+967 2 254 880', country: 'اليمن', city: 'عدن', address: 'شارع المعلا الرئيسي', notes: 'وكيل تسليم مباشر', isActive: true, createdAt: ago(6500), updatedAt: ago(150) },
    { id: 3, uuid: 'p-3', name: 'مكتب الأمان المالي — إسطنبول', partnerType: 'OFFICE', phone: '+90 212 520 4410', country: 'تركيا', city: 'إسطنبول', address: 'الفاتح — فوزي باشا', notes: 'تحويلات USD و EUR', isActive: true, createdAt: ago(6000), updatedAt: ago(100) }
  ];

  const partnerAccounts: PartnerAccountDto[] = [
    { id: 1, uuid: 'pa-1', partnerId: 1, currencyId: 1, currencyCode: 'USD', openingBalance: '10000.00', currentBalance: '18400.00', createdAt: ago(7000) },
    { id: 2, uuid: 'pa-2', partnerId: 1, currencyId: 2, currencyCode: 'SAR', openingBalance: '25000.00', currentBalance: '31200.00', createdAt: ago(7000) },
    { id: 3, uuid: 'pa-3', partnerId: 2, currencyId: 4, currencyCode: 'YER', openingBalance: '2000000.00', currentBalance: '3450000.00', createdAt: ago(6500) },
    { id: 4, uuid: 'pa-4', partnerId: 2, currencyId: 1, currencyCode: 'USD', openingBalance: '4000.00', currentBalance: '2750.00', createdAt: ago(6500) },
    { id: 5, uuid: 'pa-5', partnerId: 3, currencyId: 3, currencyCode: 'EUR', openingBalance: '8000.00', currentBalance: '11250.00', createdAt: ago(6000) }
  ];

  const partnerTxs: PartnerAccountTransactionDto[] = [
    { id: 1, uuid: 'pt-1', partnerAccountId: 1, transferId: null, chargeId: null, transactionType: 'OPENING_BALANCE', direction: 'IN', amount: '10000.00', description: 'رصيد افتتاحي', reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: ago(7000), runningBalance: '10000.00' },
    { id: 2, uuid: 'pt-2', partnerAccountId: 1, transferId: 2, chargeId: null, transactionType: 'RECEIVED_FROM_PARTNER', direction: 'IN', amount: '8400.00', description: 'حوالات واردة من دبي', reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: ago(160), runningBalance: '18400.00' }
  ];

  const feeRules: PartnerFeeRuleDto[] = [
    { id: 1, uuid: 'fr-1', partnerId: 1, feeType: 'DELIVERY_COMMISSION', calculationType: 'PERCENTAGE', percentage: '0.75', fixedAmount: null, currencyId: 1, minAmount: '5.00', maxAmount: '120.00', isActive: true, createdAt: ago(5000) },
    { id: 2, uuid: 'fr-2', partnerId: 2, feeType: 'DELIVERY_COMMISSION', calculationType: 'FIXED', percentage: null, fixedAmount: '12.00', currencyId: 1, minAmount: null, maxAmount: null, isActive: true, createdAt: ago(4500) }
  ];

  const transfers: TransferDetailDto[] = [
    {
      transfer: {
        id: 1, uuid: 'tr-1', transferNumber: 'TR-2026-84102', transferType: 'EXTERNAL',
        senderCustomerId: 1, senderPartnerId: null, onBehalfOfCustomerId: null, receiverCustomerId: 2,
        sourceCurrencyId: 1, destinationCurrencyId: 4, sourceAmount: '2500.00', exchangeRate: '535.00000000',
        destinationAmount: '1337500.00', feeAmount: '25.00', statusId: 3, statusCode: 'READY',
        notes: 'تسليم فوري بعد التحقق من البطاقة الشخصية', createdBy: 1, createdAt: ago(210), updatedAt: ago(95)
      },
      statusHistory: [
        { id: 1, transferId: 1, statusId: 1, statusCode: 'PENDING', notes: 'تم إنشاء الحوالة واستلام النقد', createdBy: 1, createdAt: ago(210) },
        { id: 2, transferId: 1, statusId: 2, statusCode: 'PROCESSING', notes: 'تم إرسال الإشعار لمكتب عدن', createdBy: 1, createdAt: ago(160) },
        { id: 3, transferId: 1, statusId: 3, statusCode: 'READY', notes: 'جاهزة للتسليم للمستلم', createdBy: 1, createdAt: ago(95) }
      ],
      delivery: null,
      charges: [
        { id: 1, uuid: 'tc-1', transferId: 1, partnerId: null, categoryId: 1, chargeType: 'REVENUE', amount: '25.00', currencyId: 1, description: 'عمولة تحويل قياسية', cashboxId: 1, createdBy: 1, createdAt: ago(210) }
      ]
    },
    {
      transfer: {
        id: 2, uuid: 'tr-2', transferNumber: 'TR-2026-84105', transferType: 'EXTERNAL',
        senderCustomerId: null, senderPartnerId: 1, onBehalfOfCustomerId: 3, receiverCustomerId: 4,
        sourceCurrencyId: 1, destinationCurrencyId: 2, sourceAmount: '4200.00', exchangeRate: '3.75000000',
        destinationAmount: '15750.00', feeAmount: '30.00', statusId: 3, statusCode: 'READY',
        notes: 'واردة من مكتب النخبة دبي لصالح طارق القحطاني', createdBy: 1, createdAt: ago(140), updatedAt: ago(60)
      },
      statusHistory: [
        { id: 4, transferId: 2, statusId: 1, statusCode: 'PENDING', notes: 'حوالة شريك مسجلة', createdBy: 1, createdAt: ago(140) },
        { id: 5, transferId: 2, statusId: 3, statusCode: 'READY', notes: 'جاهزة للصرف بالريال السعودي', createdBy: 1, createdAt: ago(60) }
      ],
      delivery: null,
      charges: []
    },
    {
      transfer: {
        id: 3, uuid: 'tr-3', transferNumber: 'TR-2026-84098', transferType: 'LOCAL',
        senderCustomerId: 4, senderPartnerId: null, onBehalfOfCustomerId: null, receiverCustomerId: 5,
        sourceCurrencyId: 1, destinationCurrencyId: 1, sourceAmount: '1150.00', exchangeRate: '1.00000000',
        destinationAmount: '1150.00', feeAmount: '10.00', statusId: 4, statusCode: 'DELIVERED',
        notes: 'حوالة محلية سريعة', createdBy: 1, createdAt: ago(380), updatedAt: ago(45)
      },
      statusHistory: [
        { id: 6, transferId: 3, statusId: 1, statusCode: 'PENDING', notes: 'تم الإنشاء', createdBy: 1, createdAt: ago(380) },
        { id: 7, transferId: 3, statusId: 3, statusCode: 'READY', notes: 'جاهز للتسليم', createdBy: 1, createdAt: ago(120) },
        { id: 8, transferId: 3, statusId: 4, statusCode: 'DELIVERED', notes: 'تم التسليم والتحقق من الهوية', createdBy: 1, createdAt: ago(45) }
      ],
      delivery: {
        id: 1, uuid: 'del-1', transferId: 3, deliveryPartnerId: null, receiverCustomerId: 5,
        transferAmount: '1150.00', deliveryFee: '0.00', deliveryFeeCurrencyId: 1, feePaidBy: 'SENDER',
        amountDelivered: '1150.00', verifiedName: 'سالم عوض باوزير', verifiedPhone: '+967 71 229 0084',
        verifiedNationalId: '0412883100', deliveredAt: ago(45), deliveredBy: 1, notes: 'تمت المطابقة', createdAt: ago(45)
      },
      charges: []
    },
    {
      transfer: {
        id: 4, uuid: 'tr-4', transferNumber: 'TR-2026-84109', transferType: 'EXTERNAL',
        senderCustomerId: 3, senderPartnerId: null, onBehalfOfCustomerId: null, receiverCustomerId: 1,
        sourceCurrencyId: 3, destinationCurrencyId: 1, sourceAmount: '1800.00', exchangeRate: '1.08400000',
        destinationAmount: '1951.20', feeAmount: '18.00', statusId: 1, statusCode: 'PENDING',
        notes: 'بانتظار اعتماد سعر الصرف والمراجعة', createdBy: 1, createdAt: ago(25), updatedAt: ago(25)
      },
      statusHistory: [
        { id: 9, transferId: 4, statusId: 1, statusCode: 'PENDING', notes: 'تم إنشاء الحوالة', createdBy: 1, createdAt: ago(25) }
      ],
      delivery: null,
      charges: []
    }
  ];

  const shipments: ShipmentDetailDto[] = [
    {
      shipment: {
        id: 1, uuid: 'sh-1', trackingNumber: 'SHP-2026-5019', senderCustomerId: 1, senderPartnerId: null,
        receiverCustomerId: 2, externalPartnerId: 2, origin: 'الرياض', destination: 'عدن',
        description: 'وثائق تجارية وعقود موثقة', weight: '1.400', quantity: 2, shippingFee: '35.00',
        currencyId: 1, statusId: 3, statusCode: 'IN_TRANSIT', transferId: 1, notes: 'شحنة مؤمّنة',
        createdBy: 1, createdAt: ago(900), updatedAt: ago(180)
      },
      statusHistory: [
        { id: 1, shipmentId: 1, statusId: 1, statusCode: 'REGISTERED', location: 'الرياض', notes: 'تم تسجيل الطرد', createdBy: 1, createdAt: ago(900) },
        { id: 2, shipmentId: 1, statusId: 2, statusCode: 'RECEIVED', location: 'مستودع الرياض', notes: 'تم الفحص والتغليف', createdBy: 1, createdAt: ago(600) },
        { id: 3, shipmentId: 1, statusId: 3, statusCode: 'IN_TRANSIT', location: 'منفذ الوديعة', notes: 'غادرت الشاحنة', createdBy: 1, createdAt: ago(180) }
      ]
    },
    {
      shipment: {
        id: 2, uuid: 'sh-2', trackingNumber: 'SHP-2026-5024', senderCustomerId: null, senderPartnerId: 1,
        receiverCustomerId: 4, externalPartnerId: 1, origin: 'دبي', destination: 'جدة',
        description: 'قطع إلكترونية دقيقة', weight: '4.850', quantity: 3, shippingFee: '190.00',
        currencyId: 2, statusId: 5, statusCode: 'READY_FOR_DELIVERY', transferId: 2, notes: null,
        createdBy: 1, createdAt: ago(1600), updatedAt: ago(70)
      },
      statusHistory: [
        { id: 4, shipmentId: 2, statusId: 1, statusCode: 'REGISTERED', location: 'دبي', notes: 'تم التسجيل', createdBy: 1, createdAt: ago(1600) },
        { id: 5, shipmentId: 2, statusId: 5, statusCode: 'READY_FOR_DELIVERY', location: 'فرع جدة', notes: 'بانتظار استلام العميل', createdBy: 1, createdAt: ago(70) }
      ]
    }
  ];

  const invoices: InvoiceDto[] = [
    {
      id: 1, uuid: 'inv-1', invoiceNumber: 'INV-2026-1042', customerId: 1, transferId: 1, shipmentId: 1,
      invoiceDate: ago(200), subtotal: '60.00', discount: '5.00', total: '55.00', currencyId: 1,
      status: 'ISSUED', createdBy: 1, createdAt: ago(200),
      items: [
        { id: 1, invoiceId: 1, description: 'رسوم حوالة خارجية TR-2026-84102', quantity: '1.000', unitPrice: '25.00', amount: '25.00' },
        { id: 2, invoiceId: 1, description: 'رسوم شحن سريع SHP-2026-5019', quantity: '1.000', unitPrice: '35.00', amount: '35.00' }
      ]
    }
  ];

  const auditLogs: AuditLogDto[] = [
    { id: 1, userId: 1, tableName: 'transfers', recordId: 3, action: 'DELIVER', oldValues: { statusCode: 'READY' }, newValues: { statusCode: 'DELIVERED', amountDelivered: '1150.00' }, createdAt: ago(45) },
    { id: 2, userId: 1, tableName: 'cashbox_transactions', recordId: 3, action: 'PARTNER_IN', oldValues: null, newValues: { cashboxId: 1, amount: '8500.00', partnerId: 1 }, createdAt: ago(130) },
    { id: 3, userId: 1, tableName: 'exchange_rates', recordId: 5, action: 'CREATE', oldValues: null, newValues: { fromCurrencyId: 3, toCurrencyId: 1, rate: '1.08400000' }, createdAt: ago(60) }
  ];

  const notifications: NotificationDto[] = [
    { id: 1, userId: 1, title: 'حوالة جاهزة للتسليم', message: 'الحوالة TR-2026-84102 بمبلغ 1,337,500 YER بانتظار حضور المستلم.', notificationType: 'TRANSFER', transferId: 1, shipmentId: null, isRead: false, createdAt: ago(95) },
    { id: 2, userId: 1, title: 'وصول شحنة لفرع جدة', message: 'الشحنة SHP-2026-5024 أصبحت جاهزة للاستلام من قِبل العميل.', notificationType: 'SHIPMENT', transferId: null, shipmentId: 2, isRead: false, createdAt: ago(70) }
  ];

  let syncStatus: SyncStatusDto = {
    edition: 'OFFLINE',
    deviceId: 'preview-workstation-01',
    tenantId: null,
    syncApiUrl: null,
    outboxEnabled: false,
    pendingCount: 0,
    failedCount: 0,
    openConflictCount: 0,
    lastPushedAt: null,
    lastPulledAt: null,
    lastPulledCursor: null,
    lastStatus: 'IDLE',
    lastError: null
  };

  const conflicts: SyncConflictDto[] = [];

  const paginate = <T,>(items: T[], page = 1, pageSize = 25): PaginatedResult<T> => ({
    rows: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize))
  });

  const transferStatuses: StatusDto[] = [
    { id: 1, code: 'PENDING', name: 'Pending', sortOrder: 1 },
    { id: 2, code: 'PROCESSING', name: 'Processing', sortOrder: 2 },
    { id: 3, code: 'READY', name: 'Ready for Delivery', sortOrder: 3 },
    { id: 4, code: 'DELIVERED', name: 'Delivered', sortOrder: 4 },
    { id: 5, code: 'CANCELLED', name: 'Cancelled', sortOrder: 5 },
    { id: 6, code: 'RETURNED', name: 'Returned', sortOrder: 6 }
  ];

  const shipmentStatuses: StatusDto[] = [
    { id: 1, code: 'REGISTERED', name: 'Registered', sortOrder: 1 },
    { id: 2, code: 'RECEIVED', name: 'Received', sortOrder: 2 },
    { id: 3, code: 'IN_TRANSIT', name: 'In Transit', sortOrder: 3 },
    { id: 4, code: 'ARRIVED', name: 'Arrived', sortOrder: 4 },
    { id: 5, code: 'READY_FOR_DELIVERY', name: 'Ready for Delivery', sortOrder: 5 },
    { id: 6, code: 'DELIVERED', name: 'Delivered', sortOrder: 6 },
    { id: 7, code: 'CANCELLED', name: 'Cancelled', sortOrder: 7 },
    { id: 8, code: 'RETURNED', name: 'Returned', sortOrder: 8 },
    { id: 9, code: 'LOST', name: 'Lost', sortOrder: 9 }
  ];

  return {
    auth: {
      async login(input: { username: string; password: string }) {
        const u = users.find((x) => x.username === input.username) ?? users[0];
        session = { user: u, authenticatedAt: new Date().toISOString() };
        return session;
      },
      async logout() {
        session = null;
        return { loggedOut: true as const };
      },
      async getSession() {
        return session;
      },
      async changePassword() {
        return { changed: true as const };
      }
    },
    users: {
      async list() { return [...users]; },
      async listRoles() { return [...roles]; },
      async create(input: { username: string; fullName: string; phone?: string; roleIds: number[] }) {
        const u: UserDto = {
          id: users.length + 1, uuid: `u-${Date.now()}`, username: input.username, fullName: input.fullName,
          phone: input.phone ?? null, isActive: true, createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          roles: roles.filter((r) => input.roleIds.includes(r.id)).map((r) => r.name),
          permissions: []
        };
        users.push(u);
        return u;
      },
      async update(input: { userId: number; fullName?: string; phone?: string | null; isActive?: boolean }) {
        const u = users.find((x) => x.id === input.userId);
        if (!u) throw new UiApiError('NOT_FOUND', 'User not found');
        if (input.fullName !== undefined) u.fullName = input.fullName;
        if (input.phone !== undefined) u.phone = input.phone;
        if (input.isActive !== undefined) u.isActive = input.isActive;
        return { ...u };
      },
      async deactivate(id: number) {
        const u = users.find((x) => x.id === id);
        if (!u) throw new UiApiError('NOT_FOUND', 'User not found');
        u.isActive = false;
        return { ...u };
      },
      async assignRoles(input: { userId: number; roleIds: number[] }) {
        const u = users.find((x) => x.id === input.userId);
        if (!u) throw new UiApiError('NOT_FOUND', 'User not found');
        u.roles = roles.filter((r) => input.roleIds.includes(r.id)).map((r) => r.name);
        return { ...u };
      }
    },
    reference: {
      async listCurrencies(includeInactive = false) {
        return currencies.filter((c) => includeInactive || c.isActive);
      },
      async createCurrency(input: { code: string; name: string; symbol?: string; decimalPlaces?: number }) {
        const c: CurrencyDto = {
          id: currencies.length + 1, uuid: `c-${Date.now()}`, code: input.code.toUpperCase(),
          name: input.name, symbol: input.symbol ?? input.code.toUpperCase(),
          decimalPlaces: input.decimalPlaces ?? 2, isActive: true, createdAt: new Date().toISOString()
        };
        currencies.push(c);
        return c;
      },
      async updateCurrency(input: { id: number; name?: string; symbol?: string; decimalPlaces?: number; isActive?: boolean }) {
        const c = currencies.find((x) => x.id === input.id);
        if (!c) throw new UiApiError('CURRENCY_NOT_FOUND', 'Currency not found');
        if (input.name !== undefined) c.name = input.name;
        if (input.symbol !== undefined) c.symbol = input.symbol;
        if (input.decimalPlaces !== undefined) c.decimalPlaces = input.decimalPlaces;
        if (input.isActive !== undefined) c.isActive = input.isActive;
        return { ...c };
      },
      async deactivateCurrency(id: number) {
        const c = currencies.find((x) => x.id === id);
        if (!c) throw new UiApiError('CURRENCY_NOT_FOUND', 'Currency not found');
        c.isActive = false;
        return { ...c };
      },
      async recordExchangeRate(input: { fromCurrencyId: number; toCurrencyId: number; rate: string; rateType?: string; effectiveAt?: string }) {
        const r: ExchangeRateDto = {
          id: rates.length + 1, uuid: `r-${Date.now()}`, fromCurrencyId: input.fromCurrencyId,
          toCurrencyId: input.toCurrencyId, rate: Number(input.rate).toFixed(8),
          rateType: input.rateType ?? 'STANDARD', effectiveAt: input.effectiveAt ?? new Date().toISOString(),
          createdBy: 1, createdAt: new Date().toISOString()
        };
        rates.unshift(r);
        return r;
      },
      async getLatestExchangeRate(input: { fromCurrencyId: number; toCurrencyId: number; rateType?: string }) {
        const r = rates.find(
          (x) =>
            x.fromCurrencyId === input.fromCurrencyId &&
            x.toCurrencyId === input.toCurrencyId &&
            (!input.rateType || x.rateType === input.rateType)
        );
        if (!r) throw new UiApiError('EXCHANGE_RATE_NOT_FOUND', 'No exchange rate found');
        return r;
      },
      async listExchangeRates(filters?: { fromCurrencyId?: number; toCurrencyId?: number; page?: number; pageSize?: number }) {
        const filtered = rates.filter((r) => {
          if (filters?.fromCurrencyId && r.fromCurrencyId !== filters.fromCurrencyId) return false;
          if (filters?.toCurrencyId && r.toCurrencyId !== filters.toCurrencyId) return false;
          return true;
        });
        return paginate(filtered, filters?.page ?? 1, filters?.pageSize ?? 25);
      },
      async listCategories(filters?: { categoryType?: 'EXPENSE' | 'REVENUE'; includeInactive?: boolean }) {
        return categories.filter((c) => {
          if (!filters?.includeInactive && !c.isActive) return false;
          if (filters?.categoryType && c.categoryType !== filters.categoryType) return false;
          return true;
        });
      },
      async createCategory(input: { name: string; categoryType: 'EXPENSE' | 'REVENUE'; description?: string }) {
        const c: FinancialCategoryDto = {
          id: categories.length + 1, uuid: `cat-${Date.now()}`, name: input.name,
          categoryType: input.categoryType, description: input.description ?? null, isActive: true
        };
        categories.push(c);
        return c;
      },
      async updateCategory(input: { id: number; name?: string; description?: string | null; isActive?: boolean }) {
        const c = categories.find((x) => x.id === input.id);
        if (!c) throw new UiApiError('NOT_FOUND', 'Category not found');
        if (input.name !== undefined) c.name = input.name;
        if (input.description !== undefined) c.description = input.description;
        if (input.isActive !== undefined) c.isActive = input.isActive;
        return { ...c };
      },
      async deactivateCategory(id: number) {
        const c = categories.find((x) => x.id === id);
        if (!c) throw new UiApiError('NOT_FOUND', 'Category not found');
        c.isActive = false;
        return { ...c };
      },
      async listTransferStatuses() { return transferStatuses; },
      async listShipmentStatuses() { return shipmentStatuses; }
    },
    customers: {
      async search(filters?: { query?: string; includeInactive?: boolean; page?: number; pageSize?: number }) {
        const q = (filters?.query ?? '').toLowerCase();
        const filtered = customers.filter((c) => {
          if (!filters?.includeInactive && !c.isActive) return false;
          if (!q) return true;
          return c.fullName.toLowerCase().includes(q) || (c.phone ?? '').includes(q) || (c.nationalId ?? '').includes(q);
        });
        return paginate(filtered, filters?.page ?? 1, filters?.pageSize ?? 50);
      },
      async getById(id: number) {
        const c = customers.find((x) => x.id === id);
        if (!c) throw new UiApiError('CUSTOMER_NOT_FOUND', 'Customer not found');
        return c;
      },
      async create(input: { fullName: string; phone?: string; nationalId?: string; address?: string; notes?: string }) {
        const c: CustomerDto = {
          id: customers.length + 1, uuid: `cu-${Date.now()}`, fullName: input.fullName,
          phone: input.phone ?? null, nationalId: input.nationalId ?? null, address: input.address ?? null,
          notes: input.notes ?? null, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        customers.unshift(c);
        return c;
      },
      async update(input: { id: number; fullName?: string; phone?: string; nationalId?: string; address?: string; notes?: string; isActive?: boolean }) {
        const c = customers.find((x) => x.id === input.id);
        if (!c) throw new UiApiError('CUSTOMER_NOT_FOUND', 'Customer not found');
        Object.assign(c, input, { updatedAt: new Date().toISOString() });
        return { ...c };
      },
      async deactivate(id: number) {
        const c = customers.find((x) => x.id === id);
        if (!c) throw new UiApiError('CUSTOMER_NOT_FOUND', 'Customer not found');
        c.isActive = false;
        return { ...c };
      }
    },
    cashboxes: {
      async list(includeInactive = false) { return cashboxes.filter((c) => includeInactive || c.isActive); },
      async getBalance(id: number) {
        const c = cashboxes.find((x) => x.id === id);
        if (!c) throw new UiApiError('CASHBOX_NOT_FOUND', 'Cashbox not found');
        return c;
      },
      async create(input: { name: string; currencyId: number; openingBalance: string }) {
        const curr = currencies.find((x) => x.id === input.currencyId);
        const cb: CashboxDto = {
          id: cashboxes.length + 1, uuid: `cb-${Date.now()}`, name: input.name, currencyId: input.currencyId,
          currencyCode: curr?.code ?? 'USD', openingBalance: Number(input.openingBalance || 0).toFixed(2),
          currentBalance: Number(input.openingBalance || 0).toFixed(2), isActive: true, createdAt: new Date().toISOString()
        };
        cashboxes.push(cb);
        return cb;
      },
      async update(input: { id: number; name?: string; isActive?: boolean }) {
        const cb = cashboxes.find((x) => x.id === input.id);
        if (!cb) throw new UiApiError('CASHBOX_NOT_FOUND', 'Cashbox not found');
        if (input.name !== undefined) cb.name = input.name;
        if (input.isActive !== undefined) cb.isActive = input.isActive;
        return { ...cb };
      },
      async deactivate(id: number) {
        const cb = cashboxes.find((x) => x.id === id);
        if (!cb) throw new UiApiError('CASHBOX_NOT_FOUND', 'Cashbox not found');
        cb.isActive = false;
        return { ...cb };
      },
      async recordMovement(input: { cashboxId: number; transactionType: 'EXPENSE' | 'REVENUE' | 'ADJUSTMENT'; direction?: 'IN' | 'OUT'; amount: string; description?: string }) {
        const cb = cashboxes.find((x) => x.id === input.cashboxId);
        if (!cb) throw new UiApiError('CASHBOX_NOT_FOUND', 'Cashbox not found');
        const dir = input.transactionType === 'REVENUE' ? 'IN' : input.transactionType === 'EXPENSE' ? 'OUT' : (input.direction ?? 'IN');
        const amt = Number(input.amount);
        const nextBal = dir === 'IN' ? Number(cb.currentBalance) + amt : Number(cb.currentBalance) - amt;
        if (nextBal < 0) throw new UiApiError('INSUFFICIENT_CASHBOX_BALANCE', 'Insufficient balance', { available: cb.currentBalance, required: input.amount });
        cb.currentBalance = nextBal.toFixed(2);
        const tx: CashboxTransactionDto = {
          id: cashboxTxs.length + 1, uuid: `ct-${Date.now()}`, cashboxId: cb.id, transferId: null, chargeId: null, partnerId: null,
          transactionType: input.transactionType, direction: dir, amount: amt.toFixed(2),
          description: input.description ?? null, reversedTransactionId: null, reversalReason: null,
          createdBy: 1, createdAt: new Date().toISOString(), runningBalance: cb.currentBalance
        };
        cashboxTxs.push(tx);
        return { transaction: tx, cashbox: { ...cb } };
      },
      async transfer(input: { fromCashboxId: number; toCashboxId: number; amount: string; description?: string }) {
        const from = cashboxes.find((x) => x.id === input.fromCashboxId);
        const to = cashboxes.find((x) => x.id === input.toCashboxId);
        if (!from || !to) throw new UiApiError('CASHBOX_NOT_FOUND', 'Cashbox not found');
        if (from.currencyId !== to.currencyId) throw new UiApiError('CURRENCY_MISMATCH', 'Currency mismatch');
        const amt = Number(input.amount);
        if (Number(from.currentBalance) < amt) throw new UiApiError('INSUFFICIENT_CASHBOX_BALANCE', 'Insufficient balance');
        from.currentBalance = (Number(from.currentBalance) - amt).toFixed(2);
        to.currentBalance = (Number(to.currentBalance) + amt).toFixed(2);
        const outTx: CashboxTransactionDto = {
          id: cashboxTxs.length + 1, uuid: `ct-${Date.now()}o`, cashboxId: from.id, transferId: null, chargeId: null, partnerId: null,
          transactionType: 'TRANSFER_OUT', direction: 'OUT', amount: amt.toFixed(2), description: input.description ?? `تحويل إلى ${to.name}`,
          reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: new Date().toISOString(), runningBalance: from.currentBalance
        };
        const inTx: CashboxTransactionDto = {
          id: cashboxTxs.length + 2, uuid: `ct-${Date.now()}i`, cashboxId: to.id, transferId: null, chargeId: null, partnerId: null,
          transactionType: 'TRANSFER_IN', direction: 'IN', amount: amt.toFixed(2), description: input.description ?? `تحويل من ${from.name}`,
          reversedTransactionId: null, reversalReason: null, createdBy: 1, createdAt: new Date().toISOString(), runningBalance: to.currentBalance
        };
        cashboxTxs.push(outTx, inTx);
        return { outTransaction: outTx, inTransaction: inTx, fromCashbox: { ...from }, toCashbox: { ...to } };
      },
      async reverseMovement(input: { transactionId: number; reason: string }) {
        const orig = cashboxTxs.find((x) => x.id === input.transactionId);
        if (!orig) throw new UiApiError('NOT_FOUND', 'Transaction not found');
        const cb = cashboxes.find((x) => x.id === orig.cashboxId)!;
        const revDir = orig.direction === 'IN' ? 'OUT' : 'IN';
        cb.currentBalance = (revDir === 'IN' ? Number(cb.currentBalance) + Number(orig.amount) : Number(cb.currentBalance) - Number(orig.amount)).toFixed(2);
        const rev: CashboxTransactionDto = {
          id: cashboxTxs.length + 1, uuid: `ct-rev-${Date.now()}`, cashboxId: cb.id, transferId: orig.transferId, chargeId: orig.chargeId, partnerId: orig.partnerId,
          transactionType: 'REVERSAL', direction: revDir, amount: orig.amount, description: `عكس القيد #${orig.id}: ${input.reason}`,
          reversedTransactionId: orig.id, reversalReason: input.reason, createdBy: 1, createdAt: new Date().toISOString(), runningBalance: cb.currentBalance
        };
        cashboxTxs.push(rev);
        return { reversal: rev, cashbox: { ...cb } };
      },
      async getStatement(cashboxId: number, filters?: { fromDate?: string; toDate?: string; page?: number; pageSize?: number }): Promise<CashboxStatementDto> {
        const cb = cashboxes.find((x) => x.id === cashboxId);
        if (!cb) throw new UiApiError('CASHBOX_NOT_FOUND', 'Cashbox not found');
        const all = cashboxTxs.filter((x) => x.cashboxId === cashboxId);
        const filtered = all.filter((x) => {
          if (filters?.fromDate && x.createdAt < filters.fromDate) return false;
          if (filters?.toDate && x.createdAt > `${filters.toDate}T23:59:59.999Z`) return false;
          return true;
        });
        const pageData = paginate(filtered, filters?.page ?? 1, filters?.pageSize ?? 25);
        return {
          cashbox: { ...cb },
          openingBalanceBeforeFromDate: cb.openingBalance,
          entries: pageData.rows,
          total: pageData.total,
          page: pageData.page,
          pageSize: pageData.pageSize,
          totalPages: pageData.totalPages
        };
      }
    },
    partners: {
      async list(filters?: { query?: string; partnerType?: 'AGENT' | 'OFFICE'; includeInactive?: boolean; page?: number; pageSize?: number }) {
        const q = (filters?.query ?? '').toLowerCase();
        const list = partners.filter((p) => {
          if (!filters?.includeInactive && !p.isActive) return false;
          if (filters?.partnerType && p.partnerType !== filters.partnerType) return false;
          if (q && !p.name.toLowerCase().includes(q) && !(p.city ?? '').toLowerCase().includes(q)) return false;
          return true;
        });
        return paginate(list, filters?.page ?? 1, filters?.pageSize ?? 50);
      },
      async getById(id: number) {
        const p = partners.find((x) => x.id === id);
        if (!p) throw new UiApiError('PARTNER_NOT_FOUND', 'Partner not found');
        return { ...p };
      },
      async create(input: { name: string; partnerType: 'AGENT' | 'OFFICE'; phone?: string; country?: string; city?: string; address?: string; notes?: string }) {
        const p: ExternalPartnerDto = {
          id: partners.length + 1, uuid: `p-${Date.now()}`, name: input.name, partnerType: input.partnerType,
          phone: input.phone ?? null, country: input.country ?? null, city: input.city ?? null,
          address: input.address ?? null, notes: input.notes ?? null, isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        partners.push(p);
        return p;
      },
      async update(input: { id: number; name?: string; partnerType?: 'AGENT' | 'OFFICE'; phone?: string | null; country?: string | null; city?: string | null; address?: string | null; notes?: string | null; isActive?: boolean }) {
        const p = partners.find((x) => x.id === input.id);
        if (!p) throw new UiApiError('PARTNER_NOT_FOUND', 'Partner not found');
        Object.assign(p, input, { updatedAt: new Date().toISOString() });
        return { ...p };
      },
      async deactivate(id: number) {
        const p = partners.find((x) => x.id === id);
        if (!p) throw new UiApiError('PARTNER_NOT_FOUND', 'Partner not found');
        p.isActive = false;
        return { ...p };
      },
      async getBalances(partnerId: number) { return partnerAccounts.filter((a) => a.partnerId === partnerId); },
      async openAccount(input: { partnerId: number; currencyId: number; openingBalance: string }) {
        const curr = currencies.find((c) => c.id === input.currencyId);
        const acc: PartnerAccountDto = {
          id: partnerAccounts.length + 1, uuid: `pa-${Date.now()}`, partnerId: input.partnerId,
          currencyId: input.currencyId, currencyCode: curr?.code ?? 'USD',
          openingBalance: Number(input.openingBalance || 0).toFixed(2),
          currentBalance: Number(input.openingBalance || 0).toFixed(2), createdAt: new Date().toISOString()
        };
        partnerAccounts.push(acc);
        return acc;
      },
      async recordMovement(input: { partnerAccountId: number; transactionType: PartnerAccountTransactionDto['transactionType']; direction?: 'IN' | 'OUT'; amount: string; description?: string; cashboxId?: number }) {
        const acc = partnerAccounts.find((a) => a.id === input.partnerAccountId);
        if (!acc) throw new UiApiError('PARTNER_ACCOUNT_NOT_FOUND', 'Account not found');
        const dir = input.transactionType === 'RECEIVED_FROM_PARTNER' || input.transactionType === 'REVENUE' ? 'IN' : input.transactionType === 'SENT_TO_PARTNER' || input.transactionType === 'EXPENSE' ? 'OUT' : (input.direction ?? 'IN');
        const amt = Number(input.amount);
        acc.currentBalance = (dir === 'IN' ? Number(acc.currentBalance) + amt : Number(acc.currentBalance) - amt).toFixed(2);
        const tx: PartnerAccountTransactionDto = {
          id: partnerTxs.length + 1, uuid: `pt-${Date.now()}`, partnerAccountId: acc.id, transferId: null, chargeId: null,
          transactionType: input.transactionType, direction: dir, amount: amt.toFixed(2),
          description: input.description ?? null, reversedTransactionId: null, reversalReason: null,
          createdBy: 1, createdAt: new Date().toISOString(), runningBalance: acc.currentBalance
        };
        partnerTxs.push(tx);
        return { transaction: tx, account: { ...acc } };
      },
      async reverseMovement(input: { transactionId: number; reason: string }) {
        const orig = partnerTxs.find((x) => x.id === input.transactionId);
        if (!orig) throw new UiApiError('NOT_FOUND', 'Transaction not found');
        const acc = partnerAccounts.find((a) => a.id === orig.partnerAccountId)!;
        const dir = orig.direction === 'IN' ? 'OUT' : 'IN';
        acc.currentBalance = (dir === 'IN' ? Number(acc.currentBalance) + Number(orig.amount) : Number(acc.currentBalance) - Number(orig.amount)).toFixed(2);
        const rev: PartnerAccountTransactionDto = {
          id: partnerTxs.length + 1, uuid: `pt-rev-${Date.now()}`, partnerAccountId: acc.id, transferId: orig.transferId, chargeId: orig.chargeId,
          transactionType: 'REVERSAL', direction: dir, amount: orig.amount, description: `عكس القيد #${orig.id}: ${input.reason}`,
          reversedTransactionId: orig.id, reversalReason: input.reason, createdBy: 1, createdAt: new Date().toISOString(), runningBalance: acc.currentBalance
        };
        partnerTxs.push(rev);
        return { reversal: rev, account: { ...acc } };
      },
      async getStatement(partnerAccountId: number, filters?: { fromDate?: string; toDate?: string; page?: number; pageSize?: number }): Promise<PartnerStatementDto> {
        const acc = partnerAccounts.find((a) => a.id === partnerAccountId);
        if (!acc) throw new UiApiError('PARTNER_ACCOUNT_NOT_FOUND', 'Account not found');
        const all = partnerTxs.filter((x) => x.partnerAccountId === partnerAccountId);
        const filtered = all.filter((x) => {
          if (filters?.fromDate && x.createdAt < filters.fromDate) return false;
          if (filters?.toDate && x.createdAt > `${filters.toDate}T23:59:59.999Z`) return false;
          return true;
        });
        const pageData = paginate(filtered, filters?.page ?? 1, filters?.pageSize ?? 25);
        return {
          account: { ...acc },
          openingBalanceBeforeFromDate: acc.openingBalance,
          entries: pageData.rows,
          total: pageData.total,
          page: pageData.page,
          pageSize: pageData.pageSize,
          totalPages: pageData.totalPages
        };
      },
      async listFeeRules(partnerId: number, includeInactive = false) {
        return feeRules.filter((f) => f.partnerId === partnerId && (includeInactive || f.isActive));
      },
      async createFeeRule(input: { partnerId: number; feeType: 'DELIVERY_COMMISSION' | 'OTHER'; calculationType: 'FIXED' | 'PERCENTAGE'; fixedAmount?: string; percentage?: string; currencyId?: number; minAmount?: string; maxAmount?: string }) {
        const fr: PartnerFeeRuleDto = {
          id: feeRules.length + 1, uuid: `fr-${Date.now()}`, partnerId: input.partnerId,
          feeType: input.feeType, calculationType: input.calculationType,
          percentage: input.percentage ?? null, fixedAmount: input.fixedAmount ?? null,
          currencyId: input.currencyId ?? null, minAmount: input.minAmount ?? null, maxAmount: input.maxAmount ?? null,
          isActive: true, createdAt: new Date().toISOString()
        };
        feeRules.push(fr);
        return fr;
      },
      async deactivateFeeRule(id: number) {
        const fr = feeRules.find((f) => f.id === id);
        if (!fr) throw new UiApiError('NOT_FOUND', 'Fee rule not found');
        fr.isActive = false;
        return { ...fr };
      }
    },
    transfers: {
      async search(filters?: { query?: string; transferNumber?: string; statusCode?: string; transferType?: 'LOCAL' | 'EXTERNAL'; fromDate?: string; toDate?: string; page?: number; pageSize?: number }) {
        const q = (filters?.query ?? filters?.transferNumber ?? '').trim().toLowerCase();
        const list = transfers
          .map((d) => d.transfer)
          .filter((t) => {
            if (filters?.statusCode && t.statusCode !== filters.statusCode) return false;
            if (filters?.transferType && t.transferType !== filters.transferType) return false;
            if (filters?.fromDate && t.createdAt < filters.fromDate) return false;
            if (filters?.toDate && t.createdAt > `${filters.toDate}T23:59:59.999Z`) return false;
            if (q && !t.transferNumber.toLowerCase().includes(q)) return false;
            return true;
          });
        return paginate(list, filters?.page ?? 1, filters?.pageSize ?? 25);
      },
      async getById(id: number) {
        const d = transfers.find((x) => x.transfer.id === id);
        if (!d) throw new UiApiError('TRANSFER_NOT_FOUND', 'Transfer not found');
        return structuredClone(d);
      },
      async create(input: {
        transferType: 'LOCAL' | 'EXTERNAL';
        senderCustomerId?: number;
        senderPartnerId?: number;
        onBehalfOfCustomerId?: number;
        receiverCustomerId?: number;
        sourceCurrencyId: number;
        destinationCurrencyId: number;
        sourceAmount: string;
        exchangeRate?: string;
        feeAmount?: string;
        cashboxId?: number;
        notes?: string;
      }) {
        const rate = input.sourceCurrencyId === input.destinationCurrencyId
          ? 1
          : Number(input.exchangeRate || rates.find((r) => r.fromCurrencyId === input.sourceCurrencyId && r.toCurrencyId === input.destinationCurrencyId)?.rate || 1);
        const srcAmt = Number(input.sourceAmount);
        const destAmt = srcAmt * rate;
        const id = transfers.length + 1;
        const num = `TR-2026-${Math.floor(84200 + Math.random() * 900)}`;
        const detail: TransferDetailDto = {
          transfer: {
            id, uuid: `tr-${Date.now()}`, transferNumber: num, transferType: input.transferType,
            senderCustomerId: input.senderCustomerId ?? null, senderPartnerId: input.senderPartnerId ?? null,
            onBehalfOfCustomerId: input.onBehalfOfCustomerId ?? null, receiverCustomerId: input.receiverCustomerId ?? null,
            sourceCurrencyId: input.sourceCurrencyId, destinationCurrencyId: input.destinationCurrencyId,
            sourceAmount: srcAmt.toFixed(2), exchangeRate: rate.toFixed(8),
            destinationAmount: destAmt.toFixed(2), feeAmount: Number(input.feeAmount || 0).toFixed(2),
            statusId: 1, statusCode: 'PENDING', notes: input.notes ?? null, createdBy: 1,
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
          },
          statusHistory: [{ id: Date.now(), transferId: id, statusId: 1, statusCode: 'PENDING', notes: 'تم إنشاء الحوالة', createdBy: 1, createdAt: new Date().toISOString() }],
          delivery: null,
          charges: []
        };
        if (input.cashboxId) {
          const cb = cashboxes.find((c) => c.id === input.cashboxId);
          if (cb) cb.currentBalance = (Number(cb.currentBalance) + srcAmt).toFixed(2);
        }
        transfers.unshift(detail);
        return structuredClone(detail);
      },
      async transitionStatus(input: { transferId: number; targetStatusCode: 'PROCESSING' | 'READY' | 'RETURNED'; reason?: string; notes?: string }) {
        const d = transfers.find((x) => x.transfer.id === input.transferId);
        if (!d) throw new UiApiError('TRANSFER_NOT_FOUND', 'Transfer not found');
        d.transfer.statusCode = input.targetStatusCode;
        d.transfer.statusId = input.targetStatusCode === 'PROCESSING' ? 2 : input.targetStatusCode === 'READY' ? 3 : 6;
        d.transfer.updatedAt = new Date().toISOString();
        d.statusHistory.push({
          id: Date.now(),
          transferId: d.transfer.id,
          statusId: d.transfer.statusId,
          statusCode: input.targetStatusCode,
          notes: input.notes ?? (input.reason ? `مرتجعة: ${input.reason}` : 'تحديث الحالة'),
          createdBy: 1,
          createdAt: new Date().toISOString()
        });
        return structuredClone(d);
      },
      async deliver(input: { transferId: number; receiverCustomerId: number; deliveryPartnerId?: number; deliveryFee?: string; deliveryFeeCurrencyId?: number; feePaidBy?: 'PARTNER' | 'RECEIVER' | 'SENDER' | 'CENTER'; amountDelivered?: string; verifiedName?: string; verifiedPhone?: string; verifiedNationalId?: string; notes?: string }) {
        const d = transfers.find((x) => x.transfer.id === input.transferId);
        if (!d) throw new UiApiError('TRANSFER_NOT_FOUND', 'Transfer not found');
        if (d.transfer.statusCode !== 'READY') throw new UiApiError('INVALID_TRANSFER_STATE', 'Transfer must be READY');
        d.transfer.statusCode = 'DELIVERED';
        d.transfer.statusId = 4;
        d.delivery = {
          id: Date.now(), uuid: `del-${Date.now()}`, transferId: d.transfer.id,
          deliveryPartnerId: input.deliveryPartnerId ?? null, receiverCustomerId: input.receiverCustomerId,
          transferAmount: d.transfer.destinationAmount, deliveryFee: Number(input.deliveryFee || 0).toFixed(2),
          deliveryFeeCurrencyId: input.deliveryFeeCurrencyId ?? null, feePaidBy: input.feePaidBy ?? 'PARTNER',
          amountDelivered: input.amountDelivered ?? d.transfer.destinationAmount,
          verifiedName: input.verifiedName ?? null, verifiedPhone: input.verifiedPhone ?? null,
          verifiedNationalId: input.verifiedNationalId ?? null, deliveredAt: new Date().toISOString(),
          deliveredBy: 1, notes: input.notes ?? null, createdAt: new Date().toISOString()
        };
        d.statusHistory.push({ id: Date.now(), transferId: d.transfer.id, statusId: 4, statusCode: 'DELIVERED', notes: input.notes ?? 'تم التسليم للمستلم', createdBy: 1, createdAt: new Date().toISOString() });
        return structuredClone(d);
      },
      async cancel(input: { transferId: number; reason: string }) {
        const d = transfers.find((x) => x.transfer.id === input.transferId);
        if (!d) throw new UiApiError('TRANSFER_NOT_FOUND', 'Transfer not found');
        d.transfer.statusCode = 'CANCELLED';
        d.transfer.statusId = 5;
        d.statusHistory.push({ id: Date.now(), transferId: d.transfer.id, statusId: 5, statusCode: 'CANCELLED', notes: `إلغاء: ${input.reason}`, createdBy: 1, createdAt: new Date().toISOString() });
        return structuredClone(d);
      },
      async addCharge(input: { transferId: number; categoryId: number; chargeType: 'EXPENSE' | 'REVENUE'; amount: string; currencyId: number; description?: string; cashboxId?: number; partnerId?: number }) {
        const d = transfers.find((x) => x.transfer.id === input.transferId);
        if (!d) throw new UiApiError('TRANSFER_NOT_FOUND', 'Transfer not found');
        const ch: TransferChargeDto = {
          id: Date.now(), uuid: `tc-${Date.now()}`, transferId: d.transfer.id, partnerId: input.partnerId ?? null,
          categoryId: input.categoryId, chargeType: input.chargeType, amount: Number(input.amount).toFixed(2),
          currencyId: input.currencyId, description: input.description ?? null, cashboxId: input.cashboxId ?? null,
          createdBy: 1, createdAt: new Date().toISOString()
        };
        d.charges.push(ch);
        return ch;
      }
    },
    shipments: {
      async search(filters?: { query?: string; trackingNumber?: string; statusCode?: string; page?: number; pageSize?: number }) {
        const q = (filters?.query ?? filters?.trackingNumber ?? '').trim().toLowerCase();
        const list = shipments.map((s) => s.shipment).filter((s) => {
          if (filters?.statusCode && s.statusCode !== filters.statusCode) return false;
          if (q && !s.trackingNumber.toLowerCase().includes(q) && !(s.destination ?? '').toLowerCase().includes(q) && !(s.origin ?? '').toLowerCase().includes(q)) return false;
          return true;
        });
        return paginate(list, filters?.page ?? 1, filters?.pageSize ?? 25);
      },
      async getById(id: number) {
        const s = shipments.find((x) => x.shipment.id === id);
        if (!s) throw new UiApiError('SHIPMENT_NOT_FOUND', 'Shipment not found');
        return structuredClone(s);
      },
      async create(input: { senderCustomerId?: number; senderPartnerId?: number; receiverCustomerId?: number; origin?: string; destination?: string; description?: string; weight?: string; quantity?: number; shippingFee?: string; currencyId?: number; transferId?: number }) {
        const id = shipments.length + 1;
        const sh: ShipmentDetailDto = {
          shipment: {
            id, uuid: `sh-${Date.now()}`, trackingNumber: `SHP-2026-${Math.floor(5100 + Math.random() * 800)}`,
            senderCustomerId: input.senderCustomerId ?? null, senderPartnerId: input.senderPartnerId ?? null,
            receiverCustomerId: input.receiverCustomerId ?? null, externalPartnerId: null,
            origin: input.origin ?? null, destination: input.destination ?? null, description: input.description ?? null,
            weight: input.weight ?? null, quantity: input.quantity ?? 1, shippingFee: Number(input.shippingFee || 0).toFixed(2),
            currencyId: input.currencyId ?? 1, statusId: 1, statusCode: 'REGISTERED', transferId: input.transferId ?? null,
            notes: null, createdBy: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
          },
          statusHistory: [{ id: Date.now(), shipmentId: id, statusId: 1, statusCode: 'REGISTERED', location: input.origin ?? null, notes: 'تم تسجيل الشحنة', createdBy: 1, createdAt: new Date().toISOString() }]
        };
        shipments.unshift(sh);
        return structuredClone(sh);
      },
      async updateStatus(input: { shipmentId: number; statusCode: string; location?: string; notes?: string }) {
        const s = shipments.find((x) => x.shipment.id === input.shipmentId);
        if (!s) throw new UiApiError('SHIPMENT_NOT_FOUND', 'Shipment not found');
        s.shipment.statusCode = input.statusCode;
        s.shipment.updatedAt = new Date().toISOString();
        s.statusHistory.push({ id: Date.now(), shipmentId: s.shipment.id, statusId: 1, statusCode: input.statusCode, location: input.location ?? null, notes: input.notes ?? null, createdBy: 1, createdAt: new Date().toISOString() });
        return structuredClone(s);
      }
    },
    invoices: {
      async search(filters?: { query?: string; invoiceNumber?: string; status?: string; customerId?: number; page?: number; pageSize?: number }) {
        const q = (filters?.query ?? filters?.invoiceNumber ?? '').trim().toLowerCase();
        const list = invoices.filter((inv) => {
          if (filters?.status && inv.status !== filters.status) return false;
          if (filters?.customerId && inv.customerId !== filters.customerId) return false;
          if (q && !inv.invoiceNumber.toLowerCase().includes(q)) return false;
          return true;
        });
        return paginate(list, filters?.page ?? 1, filters?.pageSize ?? 25);
      },
      async getById(id: number) {
        const inv = invoices.find((x) => x.id === id);
        if (!inv) throw new UiApiError('INVOICE_NOT_FOUND', 'Invoice not found');
        return structuredClone(inv);
      },
      async create(input: { customerId?: number; transferId?: number; shipmentId?: number; currencyId: number; discount?: string; items: Array<{ description: string; quantity: string; unitPrice: string }> }) {
        const subtotal = input.items.reduce((s, it) => s + Number(it.quantity) * Number(it.unitPrice), 0);
        const disc = Number(input.discount || 0);
        const inv: InvoiceDto = {
          id: invoices.length + 1, uuid: `inv-${Date.now()}`, invoiceNumber: `INV-2026-${Math.floor(1100 + Math.random() * 800)}`,
          customerId: input.customerId ?? null, transferId: input.transferId ?? null, shipmentId: input.shipmentId ?? null,
          invoiceDate: new Date().toISOString(), subtotal: subtotal.toFixed(2), discount: disc.toFixed(2),
          total: Math.max(0, subtotal - disc).toFixed(2), currencyId: input.currencyId, status: 'ISSUED',
          createdBy: 1, createdAt: new Date().toISOString(),
          items: input.items.map((it, idx) => ({ id: idx + 1, invoiceId: invoices.length + 1, description: it.description, quantity: it.quantity, unitPrice: it.unitPrice, amount: (Number(it.quantity) * Number(it.unitPrice)).toFixed(2) }))
        };
        invoices.unshift(inv);
        return structuredClone(inv);
      },
      async cancel(input: { invoiceId: number; reason: string }) {
        const inv = invoices.find((x) => x.id === input.invoiceId);
        if (!inv) throw new UiApiError('INVOICE_NOT_FOUND', 'Invoice not found');
        inv.status = 'CANCELLED';
        return structuredClone(inv);
      }
    },
    system: {
      async reconcile(): Promise<ReconciliationReportDto> {
        return {
          checkedAt: new Date().toISOString(),
          sqliteIntegrity: 'ok',
          foreignKeyViolations: 0,
          cashboxes: cashboxes.map((c) => ({ cashboxId: c.id, name: c.name, currencyId: c.currencyId, openingBalance: c.openingBalance, totalIn: '11000.00', totalOut: '1150.00', calculatedBalance: c.currentBalance, issues: [] })),
          partners: partnerAccounts.map((a) => ({ partnerAccountId: a.id, partnerId: a.partnerId, currencyId: a.currencyId, openingBalance: a.openingBalance, totalIn: '8400.00', totalOut: '0.00', calculatedBalance: a.currentBalance, issues: [] })),
          transferIssues: [],
          systemIssues: [],
          healthy: true
        };
      },
      async getDashboardSummary(): Promise<DashboardSummaryDto> {
        const partnerTotals = new Map<number, { currencyCode?: string; sum: number }>();
        for (const acc of partnerAccounts) {
          const prev = partnerTotals.get(acc.currencyId) ?? { currencyCode: acc.currencyCode, sum: 0 };
          prev.sum += Number(acc.currentBalance || 0);
          partnerTotals.set(acc.currencyId, prev);
        }
        return {
          generatedAt: new Date().toISOString(),
          counts: {
            customers: customers.filter((c) => c.isActive).length,
            partners: partners.filter((p) => p.isActive).length,
            transfersTotal: transfers.length,
            transfersPending: transfers.filter((t) => t.transfer.statusCode === 'PENDING').length,
            transfersReady: transfers.filter((t) => t.transfer.statusCode === 'READY').length,
            transfersDelivered: transfers.filter((t) => t.transfer.statusCode === 'DELIVERED').length,
            shipmentsActive: shipments.filter((s) => !['DELIVERED', 'CANCELLED', 'RETURNED'].includes(s.shipment.statusCode ?? '')).length,
            invoicesIssued: invoices.filter((i) => i.status === 'ISSUED').length
          },
          cashboxes: cashboxes.filter((c) => c.isActive).map((c) => ({
            cashboxId: c.id, name: c.name, currencyId: c.currencyId, currencyCode: c.currencyCode, currentBalance: c.currentBalance
          })),
          partnerBalancesByCurrency: [...partnerTotals.entries()].map(([currencyId, v]) => ({
            currencyId, currencyCode: v.currencyCode, totalBalance: v.sum.toFixed(2)
          }))
        };
      },
      async createBackup(targetPath?: string): Promise<BackupResultDto> {
        return { backupPath: targetPath ?? 'preview-backup.db', sizeBytes: 428032, createdAt: new Date().toISOString(), integrityCheck: 'ok', sha256: 'preview-sha256-0000' };
      },
      async verifyBackup(): Promise<BackupVerificationResultDto> {
        return { valid: true, integrityCheck: 'ok', foreignKeyViolations: 0, missingTables: [], sha256: 'preview-sha256-0000' };
      },
      async restoreBackup(backupPath?: string): Promise<RestoreBackupResultDto> {
        return { restoredFrom: backupPath ?? 'preview-backup.db', safetyBackupPath: 'pre-restore-preview.db', sha256: 'preview-sha256-0000', restoredAt: new Date().toISOString() };
      },
      async listAuditLogs(filters?: { tableName?: string; recordId?: number; userId?: number; action?: string; page?: number; pageSize?: number }) {
        const list = auditLogs.filter((l) => {
          if (filters?.tableName && l.tableName !== filters.tableName) return false;
          if (filters?.action && l.action !== filters.action) return false;
          if (filters?.recordId && l.recordId !== filters.recordId) return false;
          if (filters?.userId && l.userId !== filters.userId) return false;
          return true;
        });
        return paginate(list, filters?.page ?? 1, filters?.pageSize ?? 25);
      },
      async listNotifications(unreadOnly = false) { return notifications.filter((n) => !unreadOnly || !n.isRead); },
      async markNotificationRead(id: number) {
        const n = notifications.find((x) => x.id === id);
        if (n) n.isRead = true;
        return { updated: Boolean(n) };
      }
    },
    sync: {
      async getStatus() { return { ...syncStatus }; },
      async setEdition(input: { edition: 'OFFLINE' | 'ONLINE_SYNC'; syncApiUrl?: string; tenantId?: string }) {
        syncStatus = {
          ...syncStatus,
          edition: input.edition,
          outboxEnabled: input.edition === 'ONLINE_SYNC',
          syncApiUrl: input.syncApiUrl ?? syncStatus.syncApiUrl,
          tenantId: input.tenantId ?? syncStatus.tenantId
        };
        return { ...syncStatus };
      },
      async push() {
        if (syncStatus.edition === 'OFFLINE') throw new UiApiError('SYNC_DISABLED', 'Sync disabled');
        syncStatus.lastPushedAt = new Date().toISOString();
        return { attempted: 0, synced: 0, conflicts: 0, failed: 0 };
      },
      async pull() {
        if (syncStatus.edition === 'OFFLINE') throw new UiApiError('SYNC_DISABLED', 'Sync disabled');
        syncStatus.lastPulledAt = new Date().toISOString();
        return { records: [], nextCursor: '0', hasMore: false };
      },
      async listConflicts(onlyOpen = true) {
        return conflicts.filter((c) => !onlyOpen || c.resolutionStatus === 'OPEN');
      },
      async resolveConflict(input: { conflictId: number; resolution: SyncConflictDto['resolutionStatus'] }) {
        const c = conflicts.find((x) => x.id === input.conflictId);
        if (!c) throw new UiApiError('NOT_FOUND', 'Conflict not found');
        c.resolutionStatus = input.resolution;
        return c;
      }
    }
  };
}

const mock = createBrowserPreviewMock();

export const api = {
  auth: {
    login: (input: { username: string; password: string }) =>
      window.api ? unwrap(window.api.auth.login(input)) : mock.auth.login(input),
    logout: () => (window.api ? unwrap(window.api.auth.logout()) : mock.auth.logout()),
    getSession: () => (window.api ? unwrap(window.api.auth.getSession()) : mock.auth.getSession()),
    changePassword: (input: { currentPassword: string; newPassword: string }) =>
      window.api ? unwrap(window.api.auth.changePassword(input)) : mock.auth.changePassword()
  },
  users: {
    list: () => (window.api ? unwrap(window.api.users.list()) : mock.users.list()),
    listRoles: () => (window.api ? unwrap(window.api.users.listRoles()) : mock.users.listRoles()),
    create: (input: { username: string; password: string; fullName: string; phone?: string; roleIds: number[] }) =>
      window.api ? unwrap(window.api.users.create(input)) : mock.users.create(input),
    update: (input: { userId: number; fullName?: string; phone?: string | null; isActive?: boolean }) =>
      window.api ? unwrap(window.api.users.update(input)) : mock.users.update(input),
    deactivate: (userId: number) =>
      window.api ? unwrap(window.api.users.deactivate(userId)) : mock.users.deactivate(userId),
    assignRoles: (input: { userId: number; roleIds: number[] }) =>
      window.api ? unwrap(window.api.users.assignRoles(input)) : mock.users.assignRoles(input)
  },
  reference: {
    listCurrencies: (includeInactive = false) =>
      window.api ? unwrap(window.api.reference.listCurrencies(includeInactive)) : mock.reference.listCurrencies(includeInactive),
    createCurrency: (input: { code: string; name: string; symbol?: string; decimalPlaces: number }) =>
      window.api ? unwrap(window.api.reference.createCurrency(input)) : mock.reference.createCurrency(input),
    updateCurrency: (input: { id: number; name?: string; symbol?: string | null; decimalPlaces?: number; isActive?: boolean }) =>
      window.api ? unwrap(window.api.reference.updateCurrency(input)) : mock.reference.updateCurrency({ ...input, symbol: input.symbol ?? undefined }),
    deactivateCurrency: (id: number) =>
      window.api ? unwrap(window.api.reference.deactivateCurrency(id)) : mock.reference.deactivateCurrency(id),
    recordExchangeRate: (input: { fromCurrencyId: number; toCurrencyId: number; rate: string; rateType?: string; effectiveAt?: string }) =>
      window.api ? unwrap(window.api.reference.recordExchangeRate(input)) : mock.reference.recordExchangeRate(input),
    getLatestExchangeRate: (input: { fromCurrencyId: number; toCurrencyId: number; rateType?: string }) =>
      window.api ? unwrap(window.api.reference.getLatestExchangeRate(input)) : mock.reference.getLatestExchangeRate(input),
    listExchangeRates: (filters?: { fromCurrencyId?: number; toCurrencyId?: number; page?: number; pageSize?: number }) =>
      window.api ? unwrap(window.api.reference.listExchangeRates(filters)) : mock.reference.listExchangeRates(filters),
    listCategories: (filters?: { categoryType?: 'EXPENSE' | 'REVENUE'; includeInactive?: boolean }) =>
      window.api ? unwrap(window.api.reference.listCategories(filters)) : mock.reference.listCategories(filters),
    createCategory: (input: { name: string; categoryType: 'EXPENSE' | 'REVENUE'; description?: string }) =>
      window.api ? unwrap(window.api.reference.createCategory(input)) : mock.reference.createCategory(input),
    updateCategory: (input: { id: number; name?: string; description?: string | null; isActive?: boolean }) =>
      window.api ? unwrap(window.api.reference.updateCategory(input)) : mock.reference.updateCategory(input),
    deactivateCategory: (id: number) =>
      window.api ? unwrap(window.api.reference.deactivateCategory(id)) : mock.reference.deactivateCategory(id),
    listTransferStatuses: () =>
      window.api ? unwrap(window.api.reference.listTransferStatuses()) : mock.reference.listTransferStatuses(),
    listShipmentStatuses: () =>
      window.api ? unwrap(window.api.reference.listShipmentStatuses()) : mock.reference.listShipmentStatuses()
  },
  customers: {
    search: (filters?: { query?: string; phone?: string; nationalId?: string; includeInactive?: boolean; page?: number; pageSize?: number }) =>
      window.api ? unwrap(window.api.customers.search(filters)) : mock.customers.search(filters),
    getById: (id: number) => (window.api ? unwrap(window.api.customers.getById(id)) : mock.customers.getById(id)),
    create: (input: { fullName: string; phone?: string; nationalId?: string; address?: string; notes?: string }) =>
      window.api ? unwrap(window.api.customers.create(input)) : mock.customers.create(input),
    update: (input: { id: number; fullName?: string; phone?: string | null; nationalId?: string | null; address?: string | null; notes?: string | null; isActive?: boolean }) =>
      window.api ? unwrap(window.api.customers.update(input)) : mock.customers.update({ ...input, phone: input.phone ?? undefined, nationalId: input.nationalId ?? undefined, address: input.address ?? undefined, notes: input.notes ?? undefined }),
    deactivate: (id: number) => (window.api ? unwrap(window.api.customers.deactivate(id)) : mock.customers.deactivate(id))
  },
  cashboxes: {
    list: (includeInactive = false) =>
      window.api ? unwrap(window.api.cashboxes.list(includeInactive)) : mock.cashboxes.list(includeInactive),
    getBalance: (cashboxId: number) =>
      window.api ? unwrap(window.api.cashboxes.getBalance(cashboxId)) : mock.cashboxes.getBalance(cashboxId),
    create: (input: { name: string; currencyId: number; openingBalance: string }) =>
      window.api ? unwrap(window.api.cashboxes.create(input)) : mock.cashboxes.create(input),
    update: (input: { id: number; name?: string; isActive?: boolean }) =>
      window.api ? unwrap(window.api.cashboxes.update(input)) : mock.cashboxes.update(input),
    deactivate: (id: number) =>
      window.api ? unwrap(window.api.cashboxes.deactivate(id)) : mock.cashboxes.deactivate(id),
    recordMovement: (input: { cashboxId: number; transactionType: 'EXPENSE' | 'REVENUE' | 'ADJUSTMENT'; direction?: 'IN' | 'OUT'; amount: string; description?: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.cashboxes.recordMovement({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('cb-mov') })) : mock.cashboxes.recordMovement(input),
    transfer: (input: { fromCashboxId: number; toCashboxId: number; amount: string; description?: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.cashboxes.transfer({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('cb-tr') })) : mock.cashboxes.transfer(input),
    reverseMovement: (input: { transactionId: number; reason: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.cashboxes.reverseMovement({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('cb-rev') })) : mock.cashboxes.reverseMovement(input),
    getStatement: (cashboxId: number, filters?: { fromDate?: string; toDate?: string; page?: number; pageSize?: number; sortBy?: string; sortDir?: 'asc' | 'desc' }) =>
      window.api ? unwrap(window.api.cashboxes.getStatement(cashboxId, filters)) : mock.cashboxes.getStatement(cashboxId, filters)
  },
  partners: {
    list: (filters?: { query?: string; partnerType?: 'AGENT' | 'OFFICE'; includeInactive?: boolean; page?: number; pageSize?: number }) =>
      window.api ? unwrap(window.api.partners.list(filters)) : mock.partners.list(filters),
    getById: (id: number) =>
      window.api ? unwrap(window.api.partners.getById(id)) : mock.partners.getById(id),
    create: (input: { name: string; partnerType: 'AGENT' | 'OFFICE'; phone?: string; country?: string; city?: string; address?: string; notes?: string }) =>
      window.api ? unwrap(window.api.partners.create(input)) : mock.partners.create(input),
    update: (input: { id: number; name?: string; partnerType?: 'AGENT' | 'OFFICE'; phone?: string | null; country?: string | null; city?: string | null; address?: string | null; notes?: string | null; isActive?: boolean }) =>
      window.api ? unwrap(window.api.partners.update(input)) : mock.partners.update(input),
    deactivate: (id: number) =>
      window.api ? unwrap(window.api.partners.deactivate(id)) : mock.partners.deactivate(id),
    getBalances: (partnerId: number) =>
      window.api ? unwrap(window.api.partners.getBalances(partnerId)) : mock.partners.getBalances(partnerId),
    openAccount: (input: { partnerId: number; currencyId: number; openingBalance: string }) =>
      window.api ? unwrap(window.api.partners.openAccount(input)) : mock.partners.openAccount(input),
    recordMovement: (input: { partnerAccountId: number; transactionType: PartnerAccountTransactionDto['transactionType']; direction?: 'IN' | 'OUT'; amount: string; description?: string; cashboxId?: number; transferId?: number; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.partners.recordMovement({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('pt-mov') })) : mock.partners.recordMovement(input),
    reverseMovement: (input: { transactionId: number; reason: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.partners.reverseMovement({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('pt-rev') })) : mock.partners.reverseMovement(input),
    getStatement: (partnerAccountId: number, filters?: { fromDate?: string; toDate?: string; page?: number; pageSize?: number; sortBy?: string; sortDir?: 'asc' | 'desc' }) =>
      window.api ? unwrap(window.api.partners.getStatement(partnerAccountId, filters)) : mock.partners.getStatement(partnerAccountId, filters),
    listFeeRules: (partnerId: number, includeInactive = false) =>
      window.api ? unwrap(window.api.partners.listFeeRules(partnerId, includeInactive)) : mock.partners.listFeeRules(partnerId, includeInactive),
    createFeeRule: (input: { partnerId: number; feeType: 'DELIVERY_COMMISSION' | 'OTHER'; calculationType: 'FIXED' | 'PERCENTAGE'; fixedAmount?: string; percentage?: string; currencyId?: number; minAmount?: string; maxAmount?: string }) =>
      window.api ? unwrap(window.api.partners.createFeeRule(input)) : mock.partners.createFeeRule(input),
    deactivateFeeRule: (id: number) =>
      window.api ? unwrap(window.api.partners.deactivateFeeRule(id)) : mock.partners.deactivateFeeRule(id)
  },
  transfers: {
    search: (filters?: { query?: string; transferNumber?: string; statusCode?: string; transferType?: 'LOCAL' | 'EXTERNAL'; fromDate?: string; toDate?: string; page?: number; pageSize?: number }) =>
      window.api ? unwrap(window.api.transfers.search(filters)) : mock.transfers.search(filters),
    getById: (id: number) => (window.api ? unwrap(window.api.transfers.getById(id)) : mock.transfers.getById(id)),
    create: (input: {
      transferType: 'LOCAL' | 'EXTERNAL';
      senderCustomerId?: number;
      senderPartnerId?: number;
      onBehalfOfCustomerId?: number;
      receiverCustomerId?: number;
      sourceCurrencyId: number;
      destinationCurrencyId: number;
      sourceAmount: string;
      exchangeRate?: string;
      feeAmount?: string;
      cashboxId?: number;
      notes?: string;
      idempotencyKey?: string;
    }) =>
      window.api ? unwrap(window.api.transfers.create({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('tr-new') })) : mock.transfers.create(input),
    transitionStatus: (input: { transferId: number; targetStatusCode: 'PROCESSING' | 'READY' | 'RETURNED'; reason?: string; notes?: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.transfers.transitionStatus({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('tr-st') })) : mock.transfers.transitionStatus(input),
    deliver: (input: {
      transferId: number;
      receiverCustomerId: number;
      deliveryPartnerId?: number;
      deliveryFee?: string;
      deliveryFeeCurrencyId?: number;
      feePaidBy?: 'PARTNER' | 'RECEIVER' | 'SENDER' | 'CENTER';
      amountDelivered?: string;
      cashboxId?: number;
      verifiedName?: string;
      verifiedPhone?: string;
      verifiedNationalId?: string;
      notes?: string;
      idempotencyKey?: string;
    }) =>
      window.api ? unwrap(window.api.transfers.deliver({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('tr-del') })) : mock.transfers.deliver(input),
    cancel: (input: { transferId: number; reason: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.transfers.cancel({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('tr-can') })) : mock.transfers.cancel(input),
    addCharge: (input: { transferId: number; categoryId: number; chargeType: 'EXPENSE' | 'REVENUE'; amount: string; currencyId: number; partnerId?: number; cashboxId?: number; description?: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.transfers.addCharge({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('tr-chg') })) : mock.transfers.addCharge(input)
  },
  shipments: {
    search: (filters?: { query?: string; trackingNumber?: string; statusCode?: string; page?: number; pageSize?: number }) =>
      window.api ? unwrap(window.api.shipments.search(filters)) : mock.shipments.search(filters),
    getById: (id: number) => (window.api ? unwrap(window.api.shipments.getById(id)) : mock.shipments.getById(id)),
    create: (input: { senderCustomerId?: number; senderPartnerId?: number; receiverCustomerId?: number; externalPartnerId?: number; origin?: string; destination?: string; description?: string; weight?: string; quantity?: number; shippingFee?: string; currencyId?: number; cashboxId?: number; transferId?: number; notes?: string; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.shipments.create({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('sh-new') })) : mock.shipments.create(input),
    updateStatus: (input: { shipmentId: number; statusCode: string; location?: string; notes?: string }) =>
      window.api ? unwrap(window.api.shipments.updateStatus(input)) : mock.shipments.updateStatus(input)
  },
  invoices: {
    search: (filters?: { query?: string; invoiceNumber?: string; status?: string; customerId?: number; page?: number; pageSize?: number }) =>
      window.api ? unwrap(window.api.invoices.search(filters)) : mock.invoices.search(filters),
    getById: (id: number) => (window.api ? unwrap(window.api.invoices.getById(id)) : mock.invoices.getById(id)),
    create: (input: { customerId?: number; transferId?: number; shipmentId?: number; currencyId: number; discount?: string; items: Array<{ description: string; quantity: string; unitPrice: string }>; idempotencyKey?: string }) =>
      window.api ? unwrap(window.api.invoices.create({ ...input, idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey('inv-new') })) : mock.invoices.create(input),
    cancel: (input: { invoiceId: number; reason: string }) =>
      window.api ? unwrap(window.api.invoices.cancel(input)) : mock.invoices.cancel(input)
  },
  system: {
    reconcile: () => (window.api ? unwrap(window.api.system.reconcile()) : mock.system.reconcile()),
    getDashboardSummary: () => (window.api ? unwrap(window.api.system.getDashboardSummary()) : mock.system.getDashboardSummary()),
    createBackup: (targetPath?: string) =>
      window.api ? unwrap(window.api.system.createBackup(targetPath)) : mock.system.createBackup(targetPath),
    verifyBackup: (backupPath?: string) =>
      window.api ? unwrap(window.api.system.verifyBackup(backupPath)) : mock.system.verifyBackup(),
    restoreBackup: (backupPath?: string) =>
      window.api ? unwrap(window.api.system.restoreBackup(backupPath)) : mock.system.restoreBackup(backupPath),
    listAuditLogs: (filters?: { tableName?: string; recordId?: number; userId?: number; action?: string; page?: number; pageSize?: number }) =>
      window.api ? unwrap(window.api.system.listAuditLogs(filters)) : mock.system.listAuditLogs(filters),
    listNotifications: (unreadOnly = false) =>
      window.api ? unwrap(window.api.system.listNotifications(unreadOnly)) : mock.system.listNotifications(unreadOnly),
    markNotificationRead: (id: number) =>
      window.api ? unwrap(window.api.system.markNotificationRead(id)) : mock.system.markNotificationRead(id)
  },
  sync: {
    getStatus: () => (window.api ? unwrap(window.api.sync.getStatus()) : mock.sync.getStatus()),
    setEdition: (input: { edition: 'OFFLINE' | 'ONLINE_SYNC'; syncApiUrl?: string; tenantId?: string }) =>
      window.api ? unwrap(window.api.sync.setEdition(input)) : mock.sync.setEdition(input),
    push: (input?: { batchSize?: number; bearerToken?: string }): Promise<SyncPushResultDto> =>
      window.api ? unwrap(window.api.sync.push(input)) : mock.sync.push(),
    pull: (input?: { bearerToken?: string }): Promise<SyncPullResultDto> =>
      window.api ? unwrap(window.api.sync.pull(input)) : mock.sync.pull(),
    listConflicts: (onlyOpen = true) =>
      window.api ? unwrap(window.api.sync.listConflicts(onlyOpen)) : mock.sync.listConflicts(onlyOpen),
    resolveConflict: (input: { conflictId: number; resolution: 'RESOLVED_LOCAL' | 'RESOLVED_SERVER' | 'DISMISSED' }) =>
      window.api ? unwrap(window.api.sync.resolveConflict(input)) : mock.sync.resolveConflict(input)
  }
};

/**
 * Seeds realistic sample records into the LIVE Electron SQLite DB purely via official window.api IPC calls
 * (zero backend changes!) so empty freshly-created DBs can be explored visually in 1 click.
 */
export async function seedLiveDemoWorkspace(): Promise<void> {
  if (!isElectronBridge()) return;
  const currs = await api.reference.listCurrencies(false);
  const byCode = new Map(currs.map((c) => [c.code, c.id]));
  const usd = byCode.get('USD') ?? currs[0]?.id;
  const sar = byCode.get('SAR') ?? currs[1]?.id;
  const eur = byCode.get('EUR') ?? currs[2]?.id;
  const yer = byCode.get('YER') ?? currs[3]?.id;
  if (!usd) return;

  // 1. Exchange rates
  if (sar) {
    await api.reference.recordExchangeRate({ fromCurrencyId: usd, toCurrencyId: sar, rate: '3.75' }).catch(() => {});
    await api.reference.recordExchangeRate({ fromCurrencyId: sar, toCurrencyId: usd, rate: '0.26666667' }).catch(() => {});
  }
  if (yer) {
    await api.reference.recordExchangeRate({ fromCurrencyId: usd, toCurrencyId: yer, rate: '535' }).catch(() => {});
    if (sar) await api.reference.recordExchangeRate({ fromCurrencyId: sar, toCurrencyId: yer, rate: '142.65' }).catch(() => {});
  }
  if (eur) {
    await api.reference.recordExchangeRate({ fromCurrencyId: eur, toCurrencyId: usd, rate: '1.084' }).catch(() => {});
  }

  // 2. Categories
  const existingCats = await api.reference.listCategories();
  if (existingCats.length === 0) {
    await api.reference.createCategory({ name: 'عمولة تحويل فوري', categoryType: 'REVENUE', description: 'عمولات إرسال الحوالات' });
    await api.reference.createCategory({ name: 'عمولة وكيل خارجي', categoryType: 'EXPENSE', description: 'نصيب المكتب الموزع' });
    await api.reference.createCategory({ name: 'مصاريف تشغيلية', categoryType: 'EXPENSE', description: 'مصاريف المكتب اليومية' });
  }

  // 3. Cashboxes
  const existingCbs = await api.cashboxes.list(true);
  let usdCbId = existingCbs.find((c) => c.currencyId === usd)?.id;
  if (existingCbs.length === 0) {
    const c1 = await api.cashboxes.create({ name: 'الصندوق الرئيسي — دولار', currencyId: usd, openingBalance: '25000' });
    usdCbId = c1.id;
    if (sar) await api.cashboxes.create({ name: 'صندوق الشباك — ريال سعودي', currencyId: sar, openingBalance: '85000' });
    if (eur) await api.cashboxes.create({ name: 'خزينة اليورو', currencyId: eur, openingBalance: '12000' });
    if (yer) await api.cashboxes.create({ name: 'صندوق الصرف — ريال يمني', currencyId: yer, openingBalance: '5000000' });
  }

  // 4. Customers
  const existingCusts = await api.customers.search({ pageSize: 10 });
  let c1Id = existingCusts.rows[0]?.id;
  let c2Id = existingCusts.rows[1]?.id;
  let c3Id = existingCusts.rows[2]?.id;
  if (existingCusts.total === 0) {
    const cu1 = await api.customers.create({ fullName: 'خالد بن سعيد الحربي', phone: '+966 55 812 3409', nationalId: '1088459201', address: 'الرياض — حي العليا' });
    const cu2 = await api.customers.create({ fullName: 'محمد عبدالله الشامي', phone: '+967 77 451 2201', nationalId: '0109234811', address: 'صنعاء — شارع حدة' });
    const cu3 = await api.customers.create({ fullName: 'ندى محمود الدمشقي', phone: '+971 50 901 7742', nationalId: '78419904412', address: 'دبي — ديرة' });
    await api.customers.create({ fullName: 'طارق فهد القحطاني', phone: '+966 54 330 8821', nationalId: '1044129903', address: 'جدة — الحمراء' });
    c1Id = cu1.id;
    c2Id = cu2.id;
    c3Id = cu3.id;
  }

  // 5. Partners & accounts
  const existingPartners = await api.partners.list({ pageSize: 10 });
  let p1Id = existingPartners.rows[0]?.id;
  if (existingPartners.total === 0) {
    const p1 = await api.partners.create({ name: 'مكتب النخبة للصرافة — دبي', partnerType: 'OFFICE', phone: '+971 4 228 9100', country: 'الإمارات', city: 'دبي' });
    const p2 = await api.partners.create({ name: 'شبكة الوفاق للحوالات — عدن', partnerType: 'AGENT', phone: '+967 2 254 880', country: 'اليمن', city: 'عدن' });
    p1Id = p1.id;
    await api.partners.openAccount({ partnerId: p1.id, currencyId: usd, openingBalance: '10000' });
    if (sar) await api.partners.openAccount({ partnerId: p1.id, currencyId: sar, openingBalance: '30000' });
    await api.partners.openAccount({ partnerId: p2.id, currencyId: usd, openingBalance: '4500' });
    if (yer) await api.partners.openAccount({ partnerId: p2.id, currencyId: yer, openingBalance: '2500000' });
    await api.partners.createFeeRule({ partnerId: p1.id, feeType: 'DELIVERY_COMMISSION', calculationType: 'PERCENTAGE', percentage: '0.75', currencyId: usd });
  }

  // 6. Transfers, Shipments & Invoices
  const existingTrs = await api.transfers.search({ pageSize: 5 });
  if (existingTrs.total === 0 && c1Id && c2Id) {
    const t1 = await api.transfers.create({
      transferType: 'EXTERNAL', senderCustomerId: c1Id, receiverCustomerId: c2Id,
      sourceCurrencyId: usd, destinationCurrencyId: yer ?? usd, sourceAmount: '2500', feeAmount: '25',
      cashboxId: usdCbId, notes: 'تسليم فوري بعد التحقق من الهوية'
    });
    await api.transfers.transitionStatus({ transferId: t1.transfer.id, targetStatusCode: 'READY', notes: 'جاهز للتسليم' });

    if (p1Id && c3Id) {
      const t2 = await api.transfers.create({
        transferType: 'EXTERNAL', senderPartnerId: p1Id, onBehalfOfCustomerId: c3Id, receiverCustomerId: c1Id,
        sourceCurrencyId: usd, destinationCurrencyId: sar ?? usd, sourceAmount: '1800', feeAmount: '15',
        notes: 'حوالة واردة من مكتب دبي'
      });
      await api.transfers.transitionStatus({ transferId: t2.transfer.id, targetStatusCode: 'PROCESSING', notes: 'قيد المراجعة' });
    }

    const t3 = await api.transfers.create({
      transferType: 'LOCAL', senderCustomerId: c1Id, receiverCustomerId: c2Id,
      sourceCurrencyId: usd, destinationCurrencyId: usd, sourceAmount: '1100', feeAmount: '10',
      cashboxId: usdCbId, notes: 'حوالة محلية سريعة'
    });
    await api.transfers.transitionStatus({ transferId: t3.transfer.id, targetStatusCode: 'READY' });
    await api.transfers.deliver({
      transferId: t3.transfer.id, receiverCustomerId: c2Id, cashboxId: usdCbId,
      verifiedName: 'محمد عبدالله الشامي', verifiedPhone: '+967 77 451 2201', notes: 'تم التسليم نقداً'
    });

    await api.shipments.create({
      senderCustomerId: c1Id, receiverCustomerId: c2Id, origin: 'الرياض', destination: 'عدن',
      description: 'مستندات تجارية وعقود', weight: '1.5', quantity: 2, shippingFee: '35',
      currencyId: usd, transferId: t1.transfer.id
    });

    await api.invoices.create({
      customerId: c1Id, transferId: t1.transfer.id, currencyId: usd, discount: '5',
      items: [
        { description: `رسوم تحويل حوالة ${t1.transfer.transferNumber}`, quantity: '1', unitPrice: '25' },
        { description: 'رسوم شحن مستندات سريعة', quantity: '1', unitPrice: '35' }
      ]
    });
  }
}
