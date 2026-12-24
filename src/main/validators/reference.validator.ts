import { z } from 'zod';
import {
  isoTimestampSchema,
  optionalPositiveIntSchema,
  optionalTextSchema,
  paginationSchema,
  positiveIntSchema,
  positiveMoneySchema
} from './common.validator';

export const createCurrencySchema = z.object({
  code: z.string().trim().min(2).max(16).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(1).max(100),
  symbol: z.string().trim().max(16).nullable().optional(),
  decimalPlaces: z.number().int().min(0).max(4).default(2)
});

export const updateCurrencySchema = z.object({
  id: positiveIntSchema,
  name: z.string().trim().min(1).max(100).optional(),
  symbol: z.string().trim().max(16).nullable().optional(),
  decimalPlaces: z.number().int().min(0).max(4).optional(),
  isActive: z.boolean().optional()
});

export const recordExchangeRateSchema = z.object({
  fromCurrencyId: positiveIntSchema,
  toCurrencyId: positiveIntSchema,
  rate: positiveMoneySchema,
  rateType: z.string().trim().min(1).max(40).default('STANDARD'),
  effectiveAt: isoTimestampSchema.optional()
}).refine((d) => d.fromCurrencyId !== d.toCurrencyId, {
  message: 'fromCurrencyId and toCurrencyId must be different'
});

export const latestExchangeRateSchema = z.object({
  fromCurrencyId: positiveIntSchema,
  toCurrencyId: positiveIntSchema,
  rateType: z.string().trim().min(1).max(40).default('STANDARD')
});

export const listExchangeRatesSchema = paginationSchema.extend({
  fromCurrencyId: optionalPositiveIntSchema,
  toCurrencyId: optionalPositiveIntSchema
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(150),
  categoryType: z.enum(['EXPENSE', 'REVENUE']),
  description: optionalTextSchema
});

export const updateCategorySchema = z.object({
  id: positiveIntSchema,
  name: z.string().trim().min(1).max(150).optional(),
  description: optionalTextSchema,
  isActive: z.boolean().optional()
});

export const createCustomerSchema = z.object({
  fullName: z.string().trim().min(2).max(200),
  phone: z.string().trim().max(50).nullable().optional(),
  nationalId: z.string().trim().max(100).nullable().optional(),
  address: optionalTextSchema,
  notes: optionalTextSchema
});

export const updateCustomerSchema = z.object({
  id: positiveIntSchema,
  fullName: z.string().trim().min(2).max(200).optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  nationalId: z.string().trim().max(100).nullable().optional(),
  address: optionalTextSchema,
  notes: optionalTextSchema,
  isActive: z.boolean().optional()
});

export const searchCustomersSchema = paginationSchema.extend({
  query: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(50).optional(),
  nationalId: z.string().trim().max(100).optional(),
  includeInactive: z.boolean().default(false)
});
