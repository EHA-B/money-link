import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  addMoney,
  assertPositiveAmount,
  convertAmount,
  MoneyDecimal,
  mulMoney,
  subMoney,
  toDecimal,
  toPositiveStorageString,
  toStorageString
} from '../src/main/utils/money';
import { setupTestContext } from './helpers';

describe('Money decimal utilities and SQLite exact storage', () => {
  it('avoids floating-point inaccuracy on 0.1 + 0.2', () => {
    expect(toStorageString(addMoney('0.1', '0.2', 2), 2)).toBe('0.30');
    expect(toStorageString(subMoney('1.00', '0.90', 2), 2)).toBe('0.10');
  });

  it('handles very large amounts without precision loss', () => {
    const sum = addMoney('999999999999.99', '0.01', 2);
    expect(toStorageString(sum, 2)).toBe('1000000000000.00');
  });

  it('respects currency decimal places (0, 2, 3)', () => {
    expect(toStorageString(convertAmount('100', '1500.55', 0), 0)).toBe('150055');
    expect(toStorageString(convertAmount('100', '1.23456', 2), 2)).toBe('123.46');
    expect(toStorageString(convertAmount('10', '0.3087', 3), 3)).toBe('3.087');
  });

  it('rejects zero, negative, negative-zero, NaN, Infinity, and scientific notation', () => {
    expect(() => assertPositiveAmount('0')).toThrow();
    expect(() => assertPositiveAmount('-5.50')).toThrow();
    expect(() => toDecimal('-0')).toThrow();
    expect(() => toDecimal('-0.00')).toThrow();
    expect(() => toDecimal(-0)).toThrow();
    expect(() => toDecimal(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => toDecimal(Number.NaN)).toThrow();
    expect(() => toDecimal('1e-7')).toThrow();
    expect(() => toDecimal('1e+308')).toThrow();
    expect(() => toPositiveStorageString('0.00000001', 2)).toThrow();
    expect(toStorageString(mulMoney('3', '19.99', 2), 2)).toBe('59.97');
  });

  it('uses an isolated MoneyDecimal constructor without mutating global Decimal precision', () => {
    const defaultGlobalPrecision = Decimal.precision;
    expect(MoneyDecimal.precision).toBe(28);
    expect(defaultGlobalPrecision).toBe(20);
  });

  it('preserves exact large 4-decimal numbers across SQLite round-trip (no REAL float drift)', async () => {
    const ctx = await setupTestContext();
    try {
      const kwd = await ctx.container.services.reference.createCurrency({
        code: 'T4D',
        name: 'Four Decimal Test Currency',
        decimalPlaces: 4
      });
      const box = await ctx.container.services.cashbox.createCashbox({
        name: 'Precision Box',
        currencyId: kwd.id,
        openingBalance: '1234567890123.4567'
      });

      expect(box.openingBalance).toBe('1234567890123.4567');
      expect(box.currentBalance).toBe('1234567890123.4567');

      const reloaded = await ctx.container.services.cashbox.getCashboxBalance(box.id);
      expect(reloaded.currentBalance).toBe('1234567890123.4567');

      const raw = await ctx.db('cashboxes').where({ id: box.id }).first<{ opening_balance: string }>();
      expect(typeof raw?.opening_balance).toBe('string');
      expect(raw?.opening_balance).toBe('1234567890123.4567');

      // Sub-unit amount rounding to zero must be rejected
      await expect(
        ctx.container.services.cashbox.recordMovement({
          cashboxId: box.id,
          transactionType: 'REVENUE',
          amount: '0.00001'
        })
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    } finally {
      await ctx.cleanup();
    }
  });
});
