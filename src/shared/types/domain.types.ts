export type LedgerDirection = 'IN' | 'OUT';

export type PartnerType = 'AGENT' | 'OFFICE';
export type TransferType = 'LOCAL' | 'EXTERNAL';
export type CategoryType = 'EXPENSE' | 'REVENUE';
export type FeePaidBy = 'RECEIVER' | 'SENDER' | 'PARTNER' | 'CENTER';
export type FeeCalculationType = 'PERCENTAGE' | 'FIXED';
export type FeeType = 'DELIVERY_COMMISSION' | 'OTHER';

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

export interface CashboxReconciliationItem {
  cashboxId: number;
  name: string;
  currencyId: number;
  openingBalance: string;
  totalIn: string;
  totalOut: string;
  calculatedBalance: string;
  issues: string[];
}

export interface PartnerReconciliationItem {
  partnerAccountId: number;
  partnerId: number;
  currencyId: number;
  openingBalance: string;
  totalIn: string;
  totalOut: string;
  calculatedBalance: string;
  issues: string[];
}

export interface TransferReconciliationItem {
  transferId: number;
  transferNumber: string;
  statusCode: string;
  issues: string[];
}

export interface ReconciliationReportDto {
  checkedAt: string;
  sqliteIntegrity: string;
  foreignKeyViolations: number;
  cashboxes: CashboxReconciliationItem[];
  partners: PartnerReconciliationItem[];
  transferIssues: TransferReconciliationItem[];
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
