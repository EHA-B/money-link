import { z } from 'zod';
import { MoneyDecimal } from '../utils/money';
import {
  fromDateFilterSchema,
  idempotencyKeySchema,
  nonNegativeMoneySchema,
  optionalPositiveIntSchema,
  optionalTextSchema,
  paginationSchema,
  positiveIntSchema,
  positiveMoneySchema,
  toDateFilterSchema
} from './common.validator';

export const createTransferSchema = z.object({
  transferType: z.enum(['LOCAL', 'EXTERNAL']).default('LOCAL'),
  senderCustomerId: optionalPositiveIntSchema,
  senderPartnerId: optionalPositiveIntSchema,
  onBehalfOfCustomerId: optionalPositiveIntSchema,
  receiverCustomerId: optionalPositiveIntSchema,
  sourceCurrencyId: positiveIntSchema,
  destinationCurrencyId: positiveIntSchema,
  sourceAmount: positiveMoneySchema,
  exchangeRate: positiveMoneySchema.optional(),
  feeAmount: nonNegativeMoneySchema.default('0'),
  cashboxId: optionalPositiveIntSchema,
  notes: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
}).superRefine((d, ctx) => {
  const hasCustomer = d.senderCustomerId != null;
  const hasPartner = d.senderPartnerId != null;
  if (hasCustomer === hasPartner) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Exactly one of senderCustomerId or senderPartnerId must be provided'
    });
  }
  if (hasPartner && d.cashboxId != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Cannot specify both senderPartnerId and cashboxId on the same transfer'
    });
  }
  if (hasCustomer && d.cashboxId == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'cashboxId is required when sender is a customer'
    });
  }
});

export const searchTransfersSchema = paginationSchema.extend({
  query: z.string().trim().max(200).optional(),
  transferNumber: z.string().trim().max(64).optional(),
  statusCode: z.string().trim().max(40).optional(),
  transferType: z.enum(['LOCAL', 'EXTERNAL']).optional(),
  senderCustomerId: optionalPositiveIntSchema,
  senderPartnerId: optionalPositiveIntSchema,
  receiverCustomerId: optionalPositiveIntSchema,
  fromDate: fromDateFilterSchema.optional(),
  toDate: toDateFilterSchema.optional()
});

export const transitionTransferStatusSchema = z.object({
  transferId: positiveIntSchema,
  targetStatusCode: z.enum(['PROCESSING', 'READY', 'RETURNED']),
  reason: z.string().trim().min(3).max(500).optional(),
  notes: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
}).superRefine((d, ctx) => {
  if (d.targetStatusCode === 'RETURNED' && (!d.reason || d.reason.trim().length < 3)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'A reason (at least 3 characters) is required when returning a transfer'
    });
  }
});

export const cancelTransferSchema = z.object({
  transferId: positiveIntSchema,
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: idempotencyKeySchema
});

export const addTransferChargeSchema = z.object({
  transferId: positiveIntSchema,
  partnerId: optionalPositiveIntSchema,
  categoryId: positiveIntSchema,
  chargeType: z.enum(['EXPENSE', 'REVENUE']),
  amount: positiveMoneySchema,
  currencyId: positiveIntSchema,
  cashboxId: optionalPositiveIntSchema,
  description: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
}).superRefine((d, ctx) => {
  if (d.cashboxId != null && d.partnerId != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Specify either cashboxId or partnerId for a transfer charge, not both'
    });
  }
});

export const deliverTransferSchema = z.object({
  transferId: positiveIntSchema,
  receiverCustomerId: positiveIntSchema,
  deliveryPartnerId: optionalPositiveIntSchema,
  deliveryFee: nonNegativeMoneySchema.default('0'),
  deliveryFeeCurrencyId: optionalPositiveIntSchema,
  feePaidBy: z.enum(['RECEIVER', 'SENDER', 'PARTNER', 'CENTER']).default('RECEIVER'),
  amountDelivered: nonNegativeMoneySchema.optional(),
  cashboxId: optionalPositiveIntSchema,
  verifiedName: z.string().trim().min(1).max(200).nullable().optional(),
  verifiedPhone: z.string().trim().max(50).nullable().optional(),
  verifiedNationalId: z.string().trim().max(100).nullable().optional(),
  notes: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
}).superRefine((d, ctx) => {
  const hasCashbox = d.cashboxId != null;
  const hasPartner = d.deliveryPartnerId != null;
  if (hasCashbox === hasPartner) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Exactly one payout source (cashboxId XOR deliveryPartnerId) must be provided'
    });
  }
  if (new MoneyDecimal(d.deliveryFee).gt(0) && d.deliveryFeeCurrencyId == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'deliveryFeeCurrencyId is required when deliveryFee > 0'
    });
  }
  if (d.feePaidBy === 'PARTNER' && !hasPartner) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'deliveryPartnerId is required when feePaidBy is PARTNER'
    });
  }
});

export const createShipmentSchema = z.object({
  senderCustomerId: optionalPositiveIntSchema,
  senderPartnerId: optionalPositiveIntSchema,
  receiverCustomerId: optionalPositiveIntSchema,
  externalPartnerId: optionalPositiveIntSchema,
  origin: z.string().trim().max(200).nullable().optional(),
  destination: z.string().trim().max(200).nullable().optional(),
  description: optionalTextSchema,
  weight: nonNegativeMoneySchema.nullable().optional(),
  quantity: z.number().int().positive().max(1_000_000).default(1),
  shippingFee: nonNegativeMoneySchema.default('0'),
  currencyId: optionalPositiveIntSchema,
  cashboxId: optionalPositiveIntSchema,
  transferId: optionalPositiveIntSchema,
  notes: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
}).superRefine((d, ctx) => {
  if (d.senderCustomerId == null && d.senderPartnerId == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'At least one of senderCustomerId or senderPartnerId is required'
    });
  }
  if (new MoneyDecimal(d.shippingFee).gt(0) && d.currencyId == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'currencyId is required when shippingFee > 0'
    });
  }
  if (d.cashboxId != null && new MoneyDecimal(d.shippingFee).lte(0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'shippingFee must be greater than zero when posting to cashboxId'
    });
  }
});

export const updateShipmentStatusSchema = z.object({
  shipmentId: positiveIntSchema,
  statusCode: z.enum([
    'REGISTERED',
    'RECEIVED',
    'IN_TRANSIT',
    'ARRIVED',
    'READY_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED',
    'RETURNED',
    'LOST'
  ]),
  location: z.string().trim().max(200).nullable().optional(),
  notes: optionalTextSchema
});

export const searchShipmentsSchema = paginationSchema.extend({
  query: z.string().trim().max(200).optional(),
  trackingNumber: z.string().trim().max(64).optional(),
  statusCode: z.string().trim().max(40).optional()
});

export const createInvoiceSchema = z.object({
  customerId: optionalPositiveIntSchema,
  transferId: optionalPositiveIntSchema,
  shipmentId: optionalPositiveIntSchema,
  currencyId: positiveIntSchema,
  discount: nonNegativeMoneySchema.default('0'),
  items: z.array(
    z.object({
      description: z.string().trim().min(1).max(500),
      quantity: positiveMoneySchema,
      unitPrice: nonNegativeMoneySchema
    })
  ).min(1).max(200),
  idempotencyKey: idempotencyKeySchema
});

export const cancelInvoiceSchema = z.object({
  invoiceId: positiveIntSchema,
  reason: z.string().trim().min(3).max(500)
});

export const searchInvoicesSchema = paginationSchema.extend({
  query: z.string().trim().max(200).optional(),
  invoiceNumber: z.string().trim().max(64).optional(),
  status: z.string().trim().max(30).optional(),
  customerId: optionalPositiveIntSchema
});
