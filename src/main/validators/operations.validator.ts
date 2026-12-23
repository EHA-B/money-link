import { z } from 'zod';
import {
  idempotencyKeySchema,
  nonNegativeMoneySchema,
  optionalPositiveIntSchema,
  optionalTextSchema,
  paginationSchema,
  positiveIntSchema,
  positiveMoneySchema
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
});

export const searchTransfersSchema = paginationSchema.extend({
  transferNumber: z.string().trim().max(64).optional(),
  statusCode: z.string().trim().max(40).optional(),
  transferType: z.enum(['LOCAL', 'EXTERNAL']).optional(),
  senderCustomerId: optionalPositiveIntSchema,
  senderPartnerId: optionalPositiveIntSchema,
  receiverCustomerId: optionalPositiveIntSchema,
  fromDate: z.string().trim().optional(),
  toDate: z.string().trim().optional()
});

export const transitionTransferStatusSchema = z.object({
  transferId: positiveIntSchema,
  targetStatusCode: z.enum(['PROCESSING', 'READY']),
  notes: optionalTextSchema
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
});

export const deliverTransferSchema = z.object({
  transferId: positiveIntSchema,
  receiverCustomerId: positiveIntSchema,
  deliveryPartnerId: optionalPositiveIntSchema,
  deliveryFee: nonNegativeMoneySchema.default('0'),
  deliveryFeeCurrencyId: optionalPositiveIntSchema,
  feePaidBy: z.enum(['RECEIVER', 'SENDER', 'PARTNER', 'CENTER']).default('PARTNER'),
  amountDelivered: nonNegativeMoneySchema.optional(),
  cashboxId: optionalPositiveIntSchema,
  verifiedName: z.string().trim().max(200).nullable().optional(),
  verifiedPhone: z.string().trim().max(50).nullable().optional(),
  verifiedNationalId: z.string().trim().max(100).nullable().optional(),
  notes: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
}).superRefine((d, ctx) => {
  if (Number(d.deliveryFee) > 0 && d.deliveryFeeCurrencyId == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'deliveryFeeCurrencyId is required when deliveryFee > 0'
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
  quantity: z.number().int().positive().default(1),
  shippingFee: nonNegativeMoneySchema.default('0'),
  currencyId: optionalPositiveIntSchema,
  transferId: optionalPositiveIntSchema,
  notes: optionalTextSchema
}).superRefine((d, ctx) => {
  if (d.senderCustomerId == null && d.senderPartnerId == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'At least one of senderCustomerId or senderPartnerId is required'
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
  ).min(1)
});

export const cancelInvoiceSchema = z.object({
  invoiceId: positiveIntSchema,
  reason: z.string().trim().min(3).max(500)
});

export const searchInvoicesSchema = paginationSchema.extend({
  invoiceNumber: z.string().trim().max(64).optional(),
  status: z.string().trim().max(30).optional(),
  customerId: optionalPositiveIntSchema
});
