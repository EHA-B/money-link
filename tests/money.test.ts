import { describe, expect, it } from 'vitest';
import {
  addMoney,
  assertPositiveAmount,
  convertAmount,
  mulMoney,
  subMoney,
  toStorageString
} from '../src/main/utils/money';

describe('Money decimal utilities (Rule 17)', () => {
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

  it('rejects zero and negative values where positive amount is required', () => {
    expect(() => assertPositiveAmount('0')).toThrow();
    expect(() => assertPositiveAmount('-5.50')).toThrow();
    expect(toStorageString(mulMoney('3', '19.99', 2), 2)).toBe('59.97');
  });
});
