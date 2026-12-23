import Decimal from 'decimal.js';
import { AppError } from '../../shared/errors';
import type {
  CashboxTransactionType,
  LedgerDirection,
  PartnerTransactionType
} from '../../shared/types/domain.types';
import { toDecimal, toStorageString } from './money';

const CASHBOX_IN_TYPES: ReadonlySet<CashboxTransactionType> = new Set([
  'OPENING_BALANCE',
  'TRANSFER_IN',
  'REVENUE',
  'PARTNER_IN'
]);

const CASHBOX_OUT_TYPES: ReadonlySet<CashboxTransactionType> = new Set([
  'TRANSFER_OUT',
  'EXPENSE',
  'PARTNER_OUT'
]);

const PARTNER_IN_TYPES: ReadonlySet<PartnerTransactionType> = new Set([
  'OPENING_BALANCE',
  'RECEIVED_FROM_PARTNER',
  'REVENUE'
]);

const PARTNER_OUT_TYPES: ReadonlySet<PartnerTransactionType> = new Set([
  'SENT_TO_PARTNER',
  'EXPENSE'
]);

export function resolveCashboxDirection(
  txType: CashboxTransactionType,
  explicitDirection?: LedgerDirection
): LedgerDirection {
  if (CASHBOX_IN_TYPES.has(txType)) {
    return 'IN';
  }
  if (CASHBOX_OUT_TYPES.has(txType)) {
    return 'OUT';
  }
  if (txType === 'ADJUSTMENT' || txType === 'REVERSAL') {
    if (!explicitDirection) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Explicit direction (IN/OUT) is required for cashbox transaction type ${txType}`
      );
    }
    return explicitDirection;
  }
  throw new AppError('VALIDATION_ERROR', `Unsupported cashbox transaction type: ${String(txType)}`);
}

export function resolvePartnerDirection(
  txType: PartnerTransactionType,
  explicitDirection?: LedgerDirection
): LedgerDirection {
  if (PARTNER_IN_TYPES.has(txType)) {
    return 'IN';
  }
  if (PARTNER_OUT_TYPES.has(txType)) {
    return 'OUT';
  }
  if (txType === 'ADJUSTMENT' || txType === 'REVERSAL') {
    if (!explicitDirection) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Explicit direction (IN/OUT) is required for partner transaction type ${txType}`
      );
    }
    return explicitDirection;
  }
  throw new AppError('VALIDATION_ERROR', `Unsupported partner transaction type: ${String(txType)}`);
}

export function oppositeDirection(direction: LedgerDirection): LedgerDirection {
  return direction === 'IN' ? 'OUT' : 'IN';
}

export interface LedgerEntryLike {
  direction: LedgerDirection;
  amount: string | number | Decimal;
  transactionType?: string;
}

export interface ComputedLedgerSummary {
  totalIn: string;
  totalOut: string;
  balance: string;
}

/**
 * Single source of truth balance calculation from append-only ledger rows.
 * Note: OPENING_BALANCE rows are NOT double-counted against the passed openingBalance
 * when `hasOpeningBalanceRow` is avoided; callers store opening balance on the parent
 * row AND we sum only non-OPENING_BALANCE ledger rows unless explicitly requested.
 */
export function computeLedgerBalance(
  openingBalance: string | number | Decimal,
  rows: ReadonlyArray<LedgerEntryLike>,
  decimalPlaces = 2
): ComputedLedgerSummary {
  let totalIn = new Decimal(0);
  let totalOut = new Decimal(0);
  let running = toDecimal(openingBalance, 'openingBalance');

  for (const row of rows) {
    if (row.transactionType === 'OPENING_BALANCE') {
      continue;
    }
    const amt = toDecimal(row.amount, 'ledgerAmount');
    if (row.direction === 'IN') {
      totalIn = totalIn.plus(amt);
      running = running.plus(amt);
    } else {
      totalOut = totalOut.plus(amt);
      running = running.minus(amt);
    }
  }

  return {
    totalIn: toStorageString(totalIn, decimalPlaces),
    totalOut: toStorageString(totalOut, decimalPlaces),
    balance: toStorageString(running, decimalPlaces)
  };
}
