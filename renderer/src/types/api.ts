// Exact mirrors of src/shared/ contracts (backend untouched)

export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_INACTIVE'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'DUPLICATE_ENTRY'
  | 'HAS_DEPENDENCIES'
  | 'DATABASE_BUSY'
  | 'DATABASE_READONLY'
  | 'INTERNAL_ERROR'
  | 'TRANSFER_NOT_FOUND'
  | 'TRANSFER_ALREADY_DELIVERED'
  | 'INVALID_TRANSFER_STATE'
  | 'DUPLICATE_IDEMPOTENCY_KEY'
  | 'INSUFFICIENT_CASHBOX_BALANCE'
  | 'CASHBOX_NOT_FOUND'
  | 'CASHBOX_INACTIVE'
  | 'CURRENCY_MISMATCH'
  | 'PARTNER_NOT_FOUND'
  | 'PARTNER_ACCOUNT_NOT_FOUND'
  | 'CUSTOMER_NOT_FOUND'
  | 'CURRENCY_NOT_FOUND'
  | 'EXCHANGE_RATE_NOT_FOUND'
  | 'SHIPMENT_NOT_FOUND'
  | 'INVALID_SHIPMENT_STATE'
  | 'INVOICE_NOT_FOUND'
  | 'INVALID_INVOICE_STATE'
  | 'ALREADY_REVERSED'
  | 'SYNC_DISABLED'
  | 'SYNC_CONFLICT'
  | 'SYNC_FAILED'
  | 'INVALID_IPC_SENDER';

export interface IpcSuccess<T> {
  success: true;
  data: T;
}

export interface IpcFailure {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type IpcResponse<T> = IpcSuccess<T> | IpcFailure;

export interface PaginatedResult<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type LedgerDirection = 'IN' | 'OUT';
export type PartnerType = 'AGENT' | 'OFFICE';
export type TransferType = 'LOCAL' | 'EXTERNAL';
export type CategoryType = 'EXPENSE' | 'REVENUE';
export type FeePaidBy = 'RECEIVER' | 'SENDER' | 'PARTNER' | 'CENTER';
export type FeeCalculationType = 'PERCENTAGE' | 'FIXED';
export type FeeType = 'DELIVERY_COMMISSION' | 'OTHER';
export type AppEdition = 'OFFLINE' | 'ONLINE_SYNC';
export type SyncConflictResolution = 'OPEN' | 'RESOLVED_LOCAL' | 'RESOLVED_SERVER' | 'DISMISSED';

export type PartnerTransactionType =
  | 'OPENING_BALANCE'
  | 'RECEIVED_FROM_PARTNER'
  | 'SENT_TO_PARTNER'
  | 'EXPENSE'
  | 'REVENUE'
  | 'ADJUSTMENT'
  | 'REVERSAL';

export type CashboxTransactionType =
  | 'OPENING_BALANCE'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'EXPENSE'
  | 'REVENUE'
  | 'PARTNER_IN'
  | 'PARTNER_OUT'
  | 'ADJUSTMENT'
  | 'REVERSAL';

export interface PermissionDto {
  id: number;
  code: string;
  name: string;
  description: string | null;
}

export interface RoleDto {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
  permissions?: PermissionDto[];
}

export interface UserDto {
  id: number;
  uuid: string | null;
  username: string;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
  updatedAt: string;
  roles: string[];
  permissions: string[];
}

export interface SessionDto {
  user: UserDto;
  authenticatedAt: string;
}

export interface StatusDto {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
}

export interface CurrencyDto {
  id: number;
  uuid: string | null;
  code: string;
  name: string;
  symbol: string | null;
  decimalPlaces: number;
  isActive: boolean;
  createdAt: string;
}

export interface ExchangeRateDto {
  id: number;
  uuid: string | null;
  fromCurrencyId: number;
  toCurrencyId: number;
  rate: string;
  rateType: string;
  effectiveAt: string;
  createdBy: number | null;
  createdAt: string;
}

export interface FinancialCategoryDto {
  id: number;
  uuid: string | null;
  name: string;
  categoryType: CategoryType;
  description: string | null;
  isActive: boolean;
}

export interface CustomerDto {
  id: number;
  uuid: string | null;
  fullName: string;
  phone: string | null;
  nationalId: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExternalPartnerAccountSummaryDto {
  accountId: number;
  currencyId: number;
  currencyCode?: string;
  currentBalance: string;
}

export interface ExternalPartnerDto {
  id: number;
  uuid: string | null;
  name: string;
  partnerType: PartnerType;
  phone: string | null;
  country: string | null;
  city: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  accountsSummary?: ExternalPartnerAccountSummaryDto[];
}

export interface PartnerAccountDto {
  id: number;
  uuid: string | null;
  partnerId: number;
  currencyId: number;
  currencyCode?: string;
  openingBalance: string;
  currentBalance: string;
  createdAt: string;
}

export interface PartnerAccountTransactionDto {
  id: number;
  uuid: string | null;
  partnerAccountId: number;
  transferId: number | null;
  chargeId: number | null;
  linkedCashboxTransactionId?: number | null;
  transactionType: PartnerTransactionType;
  direction: LedgerDirection;
  amount: string;
  description: string | null;
  reversedTransactionId: number | null;
  reversalReason: string | null;
  createdBy: number | null;
  createdAt: string;
  runningBalance?: string;
}

export interface PartnerFeeRuleDto {
  id: number;
  uuid: string | null;
  partnerId: number;
  feeType: FeeType;
  calculationType: FeeCalculationType;
  percentage: string | null;
  fixedAmount: string | null;
  currencyId: number | null;
  minAmount: string | null;
  maxAmount: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface CashboxDto {
  id: number;
  uuid: string | null;
  name: string;
  currencyId: number;
  currencyCode?: string;
  openingBalance: string;
  currentBalance: string;
  isActive: boolean;
  createdAt: string;
}

export interface CashboxTransactionDto {
  id: number;
  uuid: string | null;
  cashboxId: number;
  transferId: number | null;
  chargeId: number | null;
  partnerId: number | null;
  transferGroupId?: string | null;
  transactionType: CashboxTransactionType;
  direction: LedgerDirection;
  amount: string;
  description: string | null;
  reversedTransactionId: number | null;
  reversalReason: string | null;
  createdBy: number | null;
  createdAt: string;
  runningBalance?: string;
}

export interface TransferDto {
  id: number;
  uuid: string | null;
  transferNumber: string;
  transferType: TransferType;
  senderCustomerId: number | null;
  senderPartnerId: number | null;
  onBehalfOfCustomerId: number | null;
  receiverCustomerId: number | null;
  senderCustomerName?: string | null;
  senderPartnerName?: string | null;
  receiverCustomerName?: string | null;
  sourceCurrencyId: number;
  destinationCurrencyId: number;
  sourceCurrencyCode?: string | null;
  destinationCurrencyCode?: string | null;
  sourceAmount: string;
  exchangeRate: string;
  destinationAmount: string;
  feeAmount: string;
  statusId: number;
  statusCode?: string;
  notes: string | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransferStatusHistoryDto {
  id: number;
  transferId: number;
  statusId: number;
  statusCode?: string;
  notes: string | null;
  createdBy: number | null;
  createdAt: string;
}

export interface TransferDeliveryDto {
  id: number;
  uuid: string | null;
  transferId: number;
  deliveryPartnerId: number | null;
  receiverCustomerId: number;
  transferAmount: string;
  deliveryFee: string;
  deliveryFeeCurrencyId: number | null;
  feePaidBy: FeePaidBy;
  amountDelivered: string;
  verifiedName: string | null;
  verifiedPhone: string | null;
  verifiedNationalId: string | null;
  deliveredAt: string | null;
  deliveredBy: number | null;
  notes: string | null;
  createdAt: string;
}

export interface TransferChargeDto {
  id: number;
  uuid: string | null;
  transferId: number;
  partnerId: number | null;
  categoryId: number;
  chargeType: CategoryType;
  amount: string;
  currencyId: number;
  description: string | null;
  cashboxId: number | null;
  createdBy: number | null;
  createdAt: string;
}

export interface TransferDetailDto {
  transfer: TransferDto;
  statusHistory: TransferStatusHistoryDto[];
  delivery: TransferDeliveryDto | null;
  charges: TransferChargeDto[];
}

export interface ShipmentDto {
  id: number;
  uuid: string | null;
  trackingNumber: string;
  senderCustomerId: number | null;
  senderPartnerId: number | null;
  receiverCustomerId: number | null;
  externalPartnerId: number | null;
  senderCustomerName?: string | null;
  senderPartnerName?: string | null;
  receiverCustomerName?: string | null;
  externalPartnerName?: string | null;
  origin: string | null;
  destination: string | null;
  description: string | null;
  weight: string | null;
  quantity: number;
  shippingFee: string;
  currencyId: number | null;
  currencyCode?: string | null;
  statusId: number;
  statusCode?: string;
  transferId: number | null;
  notes: string | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentStatusHistoryDto {
  id: number;
  shipmentId: number;
  statusId: number;
  statusCode?: string;
  location: string | null;
  notes: string | null;
  createdBy: number | null;
  createdAt: string;
}

export interface ShipmentDetailDto {
  shipment: ShipmentDto;
  statusHistory: ShipmentStatusHistoryDto[];
}

export interface InvoiceItemDto {
  id: number;
  invoiceId: number;
  description: string;
  quantity: string;
  unitPrice: string;
  amount: string;
}

export interface InvoiceDto {
  id: number;
  uuid: string | null;
  invoiceNumber: string;
  customerId: number | null;
  customerName?: string | null;
  transferId: number | null;
  shipmentId: number | null;
  invoiceDate: string;
  subtotal: string;
  discount: string;
  total: string;
  currencyId: number;
  currencyCode?: string | null;
  status: string;
  createdBy: number | null;
  createdAt: string;
  items?: InvoiceItemDto[];
}

export interface NotificationDto {
  id: number;
  userId: number;
  title: string;
  message: string;
  notificationType: string | null;
  transferId: number | null;
  shipmentId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogDto {
  id: number;
  userId: number | null;
  username?: string | null;
  userFullName?: string | null;
  tableName: string;
  recordId: number | null;
  action: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  createdAt: string;
}

export interface ReconciliationReportDto {
  checkedAt: string;
  sqliteIntegrity: string;
  foreignKeyViolations: number;
  cashboxes: Array<{
    cashboxId: number;
    name: string;
    currencyId: number;
    openingBalance: string;
    totalIn: string;
    totalOut: string;
    calculatedBalance: string;
    issues: string[];
  }>;
  partners: Array<{
    partnerAccountId: number;
    partnerId: number;
    currencyId: number;
    openingBalance: string;
    totalIn: string;
    totalOut: string;
    calculatedBalance: string;
    issues: string[];
  }>;
  transferIssues: Array<{
    transferId: number;
    transferNumber: string;
    statusCode: string;
    issues: string[];
  }>;
  systemIssues?: string[];
  healthy: boolean;
}

export interface BackupResultDto {
  backupPath: string;
  sizeBytes: number;
  createdAt: string;
  integrityCheck: string;
  sha256?: string;
}

export interface BackupVerificationResultDto {
  valid: boolean;
  integrityCheck: string;
  foreignKeyViolations: number;
  missingTables: string[];
  sha256?: string;
}

export interface RestoreBackupResultDto {
  restoredFrom: string;
  safetyBackupPath: string;
  sha256: string;
  restoredAt: string;
}

export interface DashboardSummaryDto {
  generatedAt: string;
  counts: {
    customers: number;
    partners: number;
    transfersTotal: number;
    transfersPending: number;
    transfersReady: number;
    transfersDelivered: number;
    shipmentsActive: number;
    invoicesIssued: number;
  };
  cashboxes: Array<{
    cashboxId: number;
    name: string;
    currencyId: number;
    currencyCode?: string;
    currentBalance: string;
  }>;
  partnerBalancesByCurrency?: Array<{
    currencyId: number;
    currencyCode?: string;
    totalBalance: string;
  }>;
}

export interface SyncPushResultDto {
  attempted: number;
  synced: number;
  conflicts: number;
  failed: number;
}

export interface SyncPullRecordDto {
  entityTable: string;
  entityUuid: string;
  operation: 'UPSERT' | 'DELETE';
  payload: Record<string, unknown>;
  syncVersion: number;
  updatedAt: string;
}

export interface SyncPullResultDto {
  records: SyncPullRecordDto[];
  nextCursor: string;
  hasMore: boolean;
}

export interface SyncStatusDto {
  edition: AppEdition;
  deviceId: string;
  tenantId: string | null;
  syncApiUrl: string | null;
  outboxEnabled: boolean;
  pendingCount: number;
  failedCount: number;
  openConflictCount: number;
  lastPushedAt: string | null;
  lastPulledAt: string | null;
  lastPulledCursor: string | null;
  lastStatus: string | null;
  lastError: string | null;
}

export interface SyncConflictDto {
  id: number;
  outboxId: number | null;
  entityTable: string;
  entityUuid: string;
  localPayload: Record<string, unknown>;
  serverPayload: Record<string, unknown>;
  resolutionStatus: SyncConflictResolution;
  resolvedBy: number | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface CashboxStatementDto {
  cashbox: CashboxDto;
  openingBalanceBeforeFromDate?: string;
  entries: CashboxTransactionDto[];
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
}

export interface PartnerStatementDto {
  account: PartnerAccountDto;
  openingBalanceBeforeFromDate?: string;
  entries: PartnerAccountTransactionDto[];
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
}

export type ColorMode = 'light' | 'dark';
export type AppLocale = 'ar' | 'en';
export type PageKey =
  | 'dashboard'
  | 'transfers'
  | 'cashboxes'
  | 'partners'
  | 'shipments'
  | 'customers'
  | 'reference'
  | 'system';

export interface WindowMoneyLinkApi {
  auth: {
    login: (input: unknown) => Promise<IpcResponse<SessionDto>>;
    logout: () => Promise<IpcResponse<{ loggedOut: true }>>;
    getSession: () => Promise<IpcResponse<SessionDto | null>>;
    changePassword: (input: unknown) => Promise<IpcResponse<{ changed: true }>>;
  };
  users: {
    create: (input: unknown) => Promise<IpcResponse<UserDto>>;
    update: (input: unknown) => Promise<IpcResponse<UserDto>>;
    deactivate: (userId: number) => Promise<IpcResponse<UserDto>>;
    assignRoles: (input: unknown) => Promise<IpcResponse<UserDto>>;
    list: () => Promise<IpcResponse<UserDto[]>>;
    listRoles: () => Promise<IpcResponse<RoleDto[]>>;
  };
  reference: {
    createCurrency: (input: unknown) => Promise<IpcResponse<CurrencyDto>>;
    updateCurrency: (input: unknown) => Promise<IpcResponse<CurrencyDto>>;
    deactivateCurrency: (id: number) => Promise<IpcResponse<CurrencyDto>>;
    listCurrencies: (includeInactive?: boolean) => Promise<IpcResponse<CurrencyDto[]>>;
    recordExchangeRate: (input: unknown) => Promise<IpcResponse<ExchangeRateDto>>;
    getLatestExchangeRate: (input: unknown) => Promise<IpcResponse<ExchangeRateDto>>;
    listExchangeRates: (filters?: unknown) => Promise<IpcResponse<PaginatedResult<ExchangeRateDto>>>;
    createCategory: (input: unknown) => Promise<IpcResponse<FinancialCategoryDto>>;
    updateCategory: (input: unknown) => Promise<IpcResponse<FinancialCategoryDto>>;
    deactivateCategory: (id: number) => Promise<IpcResponse<FinancialCategoryDto>>;
    listCategories: (filters?: unknown) => Promise<IpcResponse<FinancialCategoryDto[]>>;
    listTransferStatuses: () => Promise<IpcResponse<StatusDto[]>>;
    listShipmentStatuses: () => Promise<IpcResponse<StatusDto[]>>;
  };
  customers: {
    create: (input: unknown) => Promise<IpcResponse<CustomerDto>>;
    update: (input: unknown) => Promise<IpcResponse<CustomerDto>>;
    deactivate: (id: number) => Promise<IpcResponse<CustomerDto>>;
    getById: (id: number) => Promise<IpcResponse<CustomerDto>>;
    search: (filters?: unknown) => Promise<IpcResponse<PaginatedResult<CustomerDto>>>;
  };
  partners: {
    create: (input: unknown) => Promise<IpcResponse<ExternalPartnerDto>>;
    update: (input: unknown) => Promise<IpcResponse<ExternalPartnerDto>>;
    deactivate: (id: number) => Promise<IpcResponse<ExternalPartnerDto>>;
    getById: (id: number) => Promise<IpcResponse<ExternalPartnerDto>>;
    list: (filters?: unknown) => Promise<IpcResponse<PaginatedResult<ExternalPartnerDto>>>;
    openAccount: (input: unknown) => Promise<IpcResponse<PartnerAccountDto>>;
    recordMovement: (input: unknown) => Promise<IpcResponse<{ transaction: PartnerAccountTransactionDto; account: PartnerAccountDto }>>;
    reverseMovement: (input: unknown) => Promise<IpcResponse<{ reversal: PartnerAccountTransactionDto; account: PartnerAccountDto }>>;
    getBalances: (partnerId: number) => Promise<IpcResponse<PartnerAccountDto[]>>;
    getStatement: (partnerAccountId: number, filters?: unknown) => Promise<IpcResponse<PartnerStatementDto>>;
    createFeeRule: (input: unknown) => Promise<IpcResponse<PartnerFeeRuleDto>>;
    deactivateFeeRule: (id: number) => Promise<IpcResponse<PartnerFeeRuleDto>>;
    listFeeRules: (partnerId: number, includeInactive?: boolean) => Promise<IpcResponse<PartnerFeeRuleDto[]>>;
  };
  cashboxes: {
    create: (input: unknown) => Promise<IpcResponse<CashboxDto>>;
    update: (input: unknown) => Promise<IpcResponse<CashboxDto>>;
    deactivate: (id: number) => Promise<IpcResponse<CashboxDto>>;
    list: (includeInactive?: boolean) => Promise<IpcResponse<CashboxDto[]>>;
    getBalance: (cashboxId: number) => Promise<IpcResponse<CashboxDto>>;
    recordMovement: (input: unknown) => Promise<IpcResponse<{ transaction: CashboxTransactionDto; cashbox: CashboxDto }>>;
    transfer: (input: unknown) => Promise<IpcResponse<{ outTransaction: CashboxTransactionDto; inTransaction: CashboxTransactionDto; fromCashbox: CashboxDto; toCashbox: CashboxDto }>>;
    reverseMovement: (input: unknown) => Promise<IpcResponse<{ reversal: CashboxTransactionDto; cashbox: CashboxDto }>>;
    getStatement: (cashboxId: number, filters?: unknown) => Promise<IpcResponse<CashboxStatementDto>>;
  };
  transfers: {
    create: (input: unknown) => Promise<IpcResponse<TransferDetailDto>>;
    getById: (id: number) => Promise<IpcResponse<TransferDetailDto>>;
    search: (filters?: unknown) => Promise<IpcResponse<PaginatedResult<TransferDto>>>;
    transitionStatus: (input: unknown) => Promise<IpcResponse<TransferDetailDto>>;
    cancel: (input: unknown) => Promise<IpcResponse<TransferDetailDto>>;
    addCharge: (input: unknown) => Promise<IpcResponse<TransferChargeDto>>;
    deliver: (input: unknown) => Promise<IpcResponse<TransferDetailDto>>;
  };
  shipments: {
    create: (input: unknown) => Promise<IpcResponse<ShipmentDetailDto>>;
    getById: (id: number) => Promise<IpcResponse<ShipmentDetailDto>>;
    search: (filters?: unknown) => Promise<IpcResponse<PaginatedResult<ShipmentDto>>>;
    updateStatus: (input: unknown) => Promise<IpcResponse<ShipmentDetailDto>>;
  };
  invoices: {
    create: (input: unknown) => Promise<IpcResponse<InvoiceDto>>;
    cancel: (input: unknown) => Promise<IpcResponse<InvoiceDto>>;
    getById: (id: number) => Promise<IpcResponse<InvoiceDto>>;
    search: (filters?: unknown) => Promise<IpcResponse<PaginatedResult<InvoiceDto>>>;
  };
  system: {
    reconcile: () => Promise<IpcResponse<ReconciliationReportDto>>;
    getDashboardSummary: () => Promise<IpcResponse<DashboardSummaryDto>>;
    createBackup: (targetPath?: string) => Promise<IpcResponse<BackupResultDto>>;
    verifyBackup: (backupPath?: string) => Promise<IpcResponse<BackupVerificationResultDto>>;
    restoreBackup: (backupPath?: string) => Promise<IpcResponse<RestoreBackupResultDto>>;
    listAuditLogs: (filters?: unknown) => Promise<IpcResponse<PaginatedResult<AuditLogDto>>>;
    listNotifications: (unreadOnly?: boolean) => Promise<IpcResponse<NotificationDto[]>>;
    markNotificationRead: (id: number) => Promise<IpcResponse<{ updated: boolean }>>;
  };
  sync: {
    getStatus: () => Promise<IpcResponse<SyncStatusDto>>;
    setEdition: (input: unknown) => Promise<IpcResponse<SyncStatusDto>>;
    push: (input?: unknown) => Promise<IpcResponse<SyncPushResultDto>>;
    pull: (input?: unknown) => Promise<IpcResponse<SyncPullResultDto>>;
    listConflicts: (onlyOpen?: boolean) => Promise<IpcResponse<SyncConflictDto[]>>;
    resolveConflict: (input: unknown) => Promise<IpcResponse<SyncConflictDto>>;
  };
}

declare global {
  interface Window {
    api?: WindowMoneyLinkApi;
  }
}
