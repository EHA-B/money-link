import type Decimal from 'decimal.js';
import { AppError } from '../../shared/errors';
import type {
  CashboxTransactionType,
  LedgerDirection,
  PartnerTransactionType
} from '../../shared/types/domain.types';
import { MoneyDecimal, toDecimal, toStorageString } from './money';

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

export function assertValidLedgerDirection(
  ledgerKind: 'cashbox' | 'partner',
  txType: string,
  direction: string
): asserts direction is LedgerDirection {
  if (direction !== 'IN' && direction !== 'OUT') {
    throw new AppError('VALIDATION_ERROR', `Invalid ledger direction: ${String(direction)}`);
  }

  if (ledgerKind === 'cashbox') {
    const typed = txType as CashboxTransactionType;
    if (typed === 'TRANSFER_IN' || typed === 'REVENUE' || typed === 'PARTNER_IN') {
      if (direction !== 'IN') {
        throw new AppError('VALIDATION_ERROR', `Cashbox transaction ${txType} must have direction IN`);
      }
    } else if (CASHBOX_OUT_TYPES.has(typed)) {
      if (direction !== 'OUT') {
        throw new AppError('VALIDATION_ERROR', `Cashbox transaction ${txType} must have direction OUT`);
      }
    }
  } else {
    const typed = txType as PartnerTransactionType;
    if (typed === 'RECEIVED_FROM_PARTNER' || typed === 'REVENUE') {
      if (direction !== 'IN') {
        throw new AppError('VALIDATION_ERROR', `Partner transaction ${txType} must have direction IN`);
      }
    } else if (PARTNER_OUT_TYPES.has(typed)) {
      if (direction !== 'OUT') {
        throw new AppError('VALIDATION_ERROR', `Partner transaction ${txType} must have direction OUT`);
      }
    }
  }
}

export function resolveCashboxDirection(
  txType: CashboxTransactionType,
  explicitDirection?: LedgerDirection
): LedgerDirection {
  if (CASHBOX_IN_TYPES.has(txType)) {
    if (explicitDirection && explicitDirection !== 'IN' && txType !== 'OPENING_BALANCE') {
      throw new AppError('VALIDATION_ERROR', `Cashbox transaction ${txType} requires direction IN`);
    }
    return explicitDirection ?? 'IN';
  }
  if (CASHBOX_OUT_TYPES.has(txType)) {
    if (explicitDirection && explicitDirection !== 'OUT') {
      throw new AppError('VALIDATION_ERROR', `Cashbox transaction ${txType} requires direction OUT`);
    }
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
    if (explicitDirection && explicitDirection !== 'IN' && txType !== 'OPENING_BALANCE') {
      throw new AppError('VALIDATION_ERROR', `Partner transaction ${txType} requires direction IN`);
    }
    return explicitDirection ?? 'IN';
  }
  if (PARTNER_OUT_TYPES.has(txType)) {
    if (explicitDirection && explicitDirection !== 'OUT') {
      throw new AppError('VALIDATION_ERROR', `Partner transaction ${txType} requires direction OUT`);
    }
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
 * - Validates every row's direction (and type compatibility when `ledgerKind` is provided).
 * - Never double-counts OPENING_BALANCE: if the ledger rows contain an OPENING_BALANCE row,
 *   the ledger row is the single source of truth; otherwise falls back to `openingBalance`.
 */
export function computeLedgerBalance(
  openingBalance: string | number | Decimal,
  rows: ReadonlyArray<LedgerEntryLike>,
  decimalPlaces = 2,
  ledgerKind?: 'cashbox' | 'partner'
): ComputedLedgerSummary {
  const hasOpeningRow = rows.some((r) => r.transactionType === 'OPENING_BALANCE');
  let totalIn = new MoneyDecimal(0);
  let totalOut = new MoneyDecimal(0);
  let running = hasOpeningRow ? new MoneyDecimal(0) : toDecimal(openingBalance, 'openingBalance');

  for (const row of rows) {
    if (ledgerKind && row.transactionType) {
      assertValidLedgerDirection(ledgerKind, row.transactionType, row.direction);
    } else if (row.direction !== 'IN' && row.direction !== 'OUT') {
      throw new AppError('VALIDATION_ERROR', `Invalid ledger direction: ${String(row.direction)}`);
    }

    const amt = toDecimal(row.amount, 'ledgerAmount');
    if (row.transactionType === 'OPENING_BALANCE') {
      running = row.direction === 'IN' ? running.plus(amt) : running.minus(amt);
      continue;
    }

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
