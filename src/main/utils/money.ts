import Decimal from 'decimal.js';
import { AppError } from '../../shared/errors';

/**
 * Isolated high-precision Decimal constructor so we never mutate global Decimal settings.
 */
export const MoneyDecimal = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -9,
  toExpPos: 28
});

export type MoneyInput = string | number | Decimal;

const STRICT_DECIMAL_STRING_REGEX = /^[+-]?\d+(\.\d+)?$/;
const NEGATIVE_ZERO_STRING_REGEX = /^-\s*0+(\.0+)?$/;

export function toDecimal(value: MoneyInput, fieldName = 'amount'): Decimal {
  try {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must not be empty`);
      }
      if (!STRICT_DECIMAL_STRING_REGEX.test(trimmed)) {
        throw new AppError(
          'VALIDATION_ERROR',
          `${fieldName} must be a valid decimal string without scientific notation`
        );
      }
      if (NEGATIVE_ZERO_STRING_REGEX.test(trimmed)) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must not be negative zero`);
      }
      const d = new MoneyDecimal(trimmed);
      if (!d.isFinite()) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must be a finite numeric value`);
      }
      return d;
    }

    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must be a finite numeric value`);
      }
      if (Object.is(value, -0)) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must not be negative zero`);
      }
      const str = String(value);
      if (/[eE]/.test(str)) {
        throw new AppError(
          'VALIDATION_ERROR',
          `${fieldName} must be passed as a plain decimal string (no scientific notation)`
        );
      }
      const d = new MoneyDecimal(str);
      if (!d.isFinite()) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must be a finite numeric value`);
      }
      return d;
    }

    if (value instanceof Decimal) {
      if (!value.isFinite()) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must be a finite numeric value`);
      }
      if (value.isZero() && value.isNeg()) {
        throw new AppError('VALIDATION_ERROR', `${fieldName} must not be negative zero`);
      }
      return new MoneyDecimal(value);
    }

    throw new AppError('VALIDATION_ERROR', `${fieldName} must be a valid decimal value`);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be a valid decimal value`);
  }
}

export function roundMoney(value: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(value).toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
}

export function addMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(a).plus(toDecimal(b)).toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
}

export function subMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(a).minus(toDecimal(b)).toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
}

export function mulMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(a).times(toDecimal(b)).toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
}

export function divMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  const divisor = toDecimal(b, 'divisor');
  if (divisor.isZero()) {
    throw new AppError('VALIDATION_ERROR', 'Division by zero is not allowed');
  }
  return toDecimal(a).dividedBy(divisor).toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
}

export function convertAmount(
  sourceAmount: MoneyInput,
  exchangeRate: MoneyInput,
  destDecimalPlaces = 2
): Decimal {
  const src = toDecimal(sourceAmount, 'sourceAmount');
  const rate = toDecimal(exchangeRate, 'exchangeRate');
  if (src.lte(0)) {
    throw new AppError('VALIDATION_ERROR', 'sourceAmount must be greater than zero');
  }
  if (rate.lte(0)) {
    throw new AppError('VALIDATION_ERROR', 'exchangeRate must be greater than zero');
  }
  return src.times(rate).toDecimalPlaces(destDecimalPlaces, MoneyDecimal.ROUND_HALF_UP);
}

export function compareMoney(a: MoneyInput, b: MoneyInput): -1 | 0 | 1 {
  const cmp = toDecimal(a).comparedTo(toDecimal(b));
  return cmp < 0 ? -1 : cmp > 0 ? 1 : 0;
}

export function isPositive(value: MoneyInput): boolean {
  return toDecimal(value).gt(0);
}

export function isNonNegative(value: MoneyInput): boolean {
  return toDecimal(value).gte(0);
}

export function toStorageString(value: MoneyInput, decimalPlaces = 2): string {
  const rounded = roundMoney(value, decimalPlaces);
  // Avoid '-0.00' after rounding tiny negative numbers
  const normalized = rounded.isZero() ? new MoneyDecimal(0) : rounded;
  return normalized.toFixed(decimalPlaces);
}

/**
 * Validates that the value is strictly positive BEFORE and AFTER rounding to `decimalPlaces`.
 * Prevents sub-cent inputs (e.g. '0.00000001') from silently rounding to '0.00'.
 */
export function toPositiveStorageString(
  value: MoneyInput,
  decimalPlaces = 2,
  fieldName = 'amount'
): string {
  const raw = toDecimal(value, fieldName);
  if (raw.lte(0)) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be greater than zero`);
  }
  const rounded = raw.toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
  if (rounded.lte(0)) {
    throw new AppError(
      'VALIDATION_ERROR',
      `${fieldName} rounds to zero at ${decimalPlaces} decimal places`
    );
  }
  return rounded.toFixed(decimalPlaces);
}

/**
 * Validates that the value is non-negative and formats it cleanly for storage.
 */
export function toNonNegativeStorageString(
  value: MoneyInput,
  decimalPlaces = 2,
  fieldName = 'amount'
): string {
  const raw = toDecimal(value, fieldName);
  if (raw.lt(0)) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} cannot be negative`);
  }
  const rounded = raw.toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
  const normalized = rounded.isZero() ? new MoneyDecimal(0) : rounded;
  return normalized.toFixed(decimalPlaces);
}

export function toRateString(value: MoneyInput, decimalPlaces = 8): string {
  const d = toDecimal(value, 'exchangeRate');
  if (d.lte(0)) {
    throw new AppError('VALIDATION_ERROR', 'exchangeRate must be greater than zero');
  }
  const rounded = d.toDecimalPlaces(decimalPlaces, MoneyDecimal.ROUND_HALF_UP);
  if (rounded.lte(0)) {
    throw new AppError(
      'VALIDATION_ERROR',
      `exchangeRate rounds to zero at ${decimalPlaces} decimal places`
    );
  }
  return rounded.toFixed(decimalPlaces);
}

export function assertPositiveAmount(value: MoneyInput, fieldName = 'amount'): Decimal {
  const d = toDecimal(value, fieldName);
  if (d.lte(0)) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be greater than zero`);
  }
  return d;
}

export function assertNonNegativeAmount(value: MoneyInput, fieldName = 'amount'): Decimal {
  const d = toDecimal(value, fieldName);
  if (d.lt(0)) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} cannot be negative`);
  }
  return d;
}
