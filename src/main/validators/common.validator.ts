import { z } from 'zod';

export const positiveIntSchema = z.number().int().positive();
export const optionalPositiveIntSchema = z.number().int().positive().nullable().optional();

const numericStringRegex = /^-?\d+(\.\d{1,8})?$/;

export const moneyInputSchema = z
  .union([z.string().trim().regex(numericStringRegex, 'Invalid decimal amount'), z.number().finite()])
  .transform((v) => String(v));

export const positiveMoneySchema = moneyInputSchema.refine(
  (v) => Number(v) > 0,
  { message: 'Amount must be greater than zero' }
);

export const nonNegativeMoneySchema = moneyInputSchema.refine(
  (v) => Number(v) >= 0,
  { message: 'Amount cannot be negative' }
);

export const paginationSchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(200).default(25),
  sortBy: z.string().trim().max(64).optional(),
  sortDir: z.enum(['asc', 'desc']).optional()
});

export const idempotencyKeySchema = z.string().trim().min(1).max(128).optional();
export const nonEmptyTextSchema = z.string().trim().min(1);
export const optionalTextSchema = z.string().trim().max(2000).nullable().optional();
export const directionSchema = z.enum(['IN', 'OUT']);
