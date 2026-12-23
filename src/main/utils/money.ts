import Decimal from 'decimal.js';
import { AppError } from '../../shared/errors';

// High precision configuration for financial math (Rule 17)
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -9,
  toExpPos: 28
});

export type MoneyInput = string | number | Decimal;

export function toDecimal(value: MoneyInput, fieldName = 'amount'): Decimal {
  try {
    const d = value instanceof Decimal ? value : new Decimal(value);
    if (!d.isFinite()) {
      throw new AppError('VALIDATION_ERROR', `${fieldName} must be a finite numeric value`);
    }
    return d;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be a valid decimal value`);
  }
}

export function roundMoney(value: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(value).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
}

export function addMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(a).plus(toDecimal(b)).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
}

export function subMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(a).minus(toDecimal(b)).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
}

export function mulMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  return toDecimal(a).times(toDecimal(b)).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
}

export function divMoney(a: MoneyInput, b: MoneyInput, decimalPlaces = 2): Decimal {
  const divisor = toDecimal(b, 'divisor');
  if (divisor.isZero()) {
    throw new AppError('VALIDATION_ERROR', 'Division by zero is not allowed');
  }
  return toDecimal(a).dividedBy(divisor).toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP);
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
  return src.times(rate).toDecimalPlaces(destDecimalPlaces, Decimal.ROUND_HALF_UP);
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
  return roundMoney(value, decimalPlaces).toFixed(decimalPlaces);
}

export function toRateString(value: MoneyInput, decimalPlaces = 8): string {
  const d = toDecimal(value, 'exchangeRate');
  if (d.lte(0)) {
    throw new AppError('VALIDATION_ERROR', 'exchangeRate must be greater than zero');
  }
  return d.toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP).toFixed(decimalPlaces);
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
