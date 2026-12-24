import { z } from 'zod';
import { MoneyDecimal } from '../utils/money';

export const PG_INT32_MAX = 2_147_483_647;

export const positiveIntSchema = z.number().int().positive().max(PG_INT32_MAX);
export const optionalPositiveIntSchema = positiveIntSchema.nullable().optional();

const numericStringRegex = /^-?\d+(\.\d{1,8})?$/;
const negativeZeroRegex = /^-0+(\.0+)?$/;

export const moneyInputSchema = z
  .union([
    z
      .string()
      .trim()
      .regex(numericStringRegex, 'Invalid decimal amount')
      .refine((v) => !negativeZeroRegex.test(v), 'Amount must not be negative zero'),
    z
      .number()
      .finite()
      .refine((n) => !Object.is(n, -0), 'Amount must not be negative zero')
      .refine((n) => !/[eE]/.test(String(n)), 'Scientific notation is not allowed; pass a plain decimal string')
  ])
  .transform((v) => String(v));

export const positiveMoneySchema = moneyInputSchema.refine(
  (v) => new MoneyDecimal(v).gt(0),
  { message: 'Amount must be greater than zero' }
);

export const nonNegativeMoneySchema = moneyInputSchema.refine(
  (v) => new MoneyDecimal(v).gte(0),
  { message: 'Amount cannot be negative' }
);

const ISO_DATETIME_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/;
const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function parseIsoTimestamp(raw: string): string | null {
  const m = ISO_DATETIME_TZ_REGEX.exec(raw);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  if (!isValidCalendarDate(year, month, day)) return null;
  if (hour > 23 || min > 59 || sec > 59) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export const isoTimestampSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const iso = parseIsoTimestamp(val);
    if (!iso) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Must be a valid ISO-8601 timestamp with timezone (e.g. 2026-12-24T12:00:00.000Z)'
      });
      return z.NEVER;
    }
    return iso;
  });

export const fromDateFilterSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const dateMatch = ISO_DATE_ONLY_REGEX.exec(val);
    if (dateMatch) {
      const y = Number(dateMatch[1]);
      const mo = Number(dateMatch[2]);
      const d = Number(dateMatch[3]);
      if (!isValidCalendarDate(y, mo, d)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid calendar date' });
        return z.NEVER;
      }
      return new Date(Date.UTC(y, mo - 1, d, 0, 0, 0, 0)).toISOString();
    }
    const iso = parseIsoTimestamp(val);
    if (!iso) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'fromDate must be YYYY-MM-DD or valid ISO-8601 timestamp with timezone'
      });
      return z.NEVER;
    }
    return iso;
  });

export const toDateFilterSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const dateMatch = ISO_DATE_ONLY_REGEX.exec(val);
    if (dateMatch) {
      const y = Number(dateMatch[1]);
      const mo = Number(dateMatch[2]);
      const d = Number(dateMatch[3]);
      if (!isValidCalendarDate(y, mo, d)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid calendar date' });
        return z.NEVER;
      }
      return new Date(Date.UTC(y, mo - 1, d, 23, 59, 59, 999)).toISOString();
    }
    const iso = parseIsoTimestamp(val);
    if (!iso) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'toDate must be YYYY-MM-DD or valid ISO-8601 timestamp with timezone'
      });
      return z.NEVER;
    }
    return iso;
  });

export const booleanFlagSchema = z.boolean().optional().default(false);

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
