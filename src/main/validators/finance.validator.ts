import { z } from 'zod';
import {
  directionSchema,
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

export const createPartnerSchema = z.object({
  name: z.string().trim().min(2).max(200),
  partnerType: z.enum(['AGENT', 'OFFICE']),
  phone: z.string().trim().max(50).nullable().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  address: optionalTextSchema,
  notes: optionalTextSchema
});

export const updatePartnerSchema = z.object({
  id: positiveIntSchema,
  name: z.string().trim().min(2).max(200).optional(),
  partnerType: z.enum(['AGENT', 'OFFICE']).optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  address: optionalTextSchema,
  notes: optionalTextSchema,
  isActive: z.boolean().optional()
});

export const listPartnersSchema = paginationSchema.extend({
  query: z.string().trim().max(200).optional(),
  partnerType: z.enum(['AGENT', 'OFFICE']).optional(),
  includeInactive: z.boolean().default(false)
});

export const openPartnerAccountSchema = z.object({
  partnerId: positiveIntSchema,
  currencyId: positiveIntSchema,
  openingBalance: nonNegativeMoneySchema.default('0')
});

export const recordPartnerMovementSchema = z.object({
  partnerAccountId: positiveIntSchema,
  transactionType: z.enum([
    'RECEIVED_FROM_PARTNER',
    'SENT_TO_PARTNER',
    'EXPENSE',
    'REVENUE',
    'ADJUSTMENT'
  ]),
  direction: directionSchema.optional(),
  amount: positiveMoneySchema,
  description: optionalTextSchema,
  cashboxId: optionalPositiveIntSchema,
  transferId: optionalPositiveIntSchema,
  idempotencyKey: idempotencyKeySchema
});

export const reverseMovementSchema = z.object({
  transactionId: positiveIntSchema,
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: idempotencyKeySchema
});

export const createFeeRuleSchema = z.object({
  partnerId: positiveIntSchema,
  feeType: z.enum(['DELIVERY_COMMISSION', 'OTHER']).default('DELIVERY_COMMISSION'),
  calculationType: z.enum(['PERCENTAGE', 'FIXED']),
  percentage: nonNegativeMoneySchema.nullable().optional(),
  fixedAmount: nonNegativeMoneySchema.nullable().optional(),
  currencyId: optionalPositiveIntSchema,
  minAmount: nonNegativeMoneySchema.nullable().optional(),
  maxAmount: nonNegativeMoneySchema.nullable().optional()
}).superRefine((d, ctx) => {
  if (d.calculationType === 'PERCENTAGE' && (d.percentage == null || d.fixedAmount != null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'PERCENTAGE rule requires percentage and forbids fixedAmount'
    });
  }
  if (d.calculationType === 'FIXED' && (d.fixedAmount == null || d.percentage != null)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'FIXED rule requires fixedAmount and forbids percentage'
    });
  }
});

export const createCashboxSchema = z.object({
  name: z.string().trim().min(2).max(150),
  currencyId: positiveIntSchema,
  openingBalance: nonNegativeMoneySchema.default('0')
});

export const updateCashboxSchema = z.object({
  id: positiveIntSchema,
  name: z.string().trim().min(2).max(150).optional(),
  isActive: z.boolean().optional()
});

export const recordCashboxMovementSchema = z.object({
  cashboxId: positiveIntSchema,
  transactionType: z.enum(['EXPENSE', 'REVENUE', 'ADJUSTMENT']),
  direction: directionSchema.optional(),
  amount: positiveMoneySchema,
  description: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
});

export const cashboxTransferSchema = z.object({
  fromCashboxId: positiveIntSchema,
  toCashboxId: positiveIntSchema,
  amount: positiveMoneySchema,
  description: optionalTextSchema,
  idempotencyKey: idempotencyKeySchema
}).refine((d) => d.fromCashboxId !== d.toCashboxId, {
  message: 'Source and destination cashboxes must be different'
});

export const statementFilterSchema = paginationSchema.extend({
  fromDate: fromDateFilterSchema.optional(),
  toDate: toDateFilterSchema.optional()
});
