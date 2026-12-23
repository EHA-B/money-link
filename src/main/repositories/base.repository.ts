import type { Knex } from 'knex';
import type { PaginatedResult } from '../../shared/types/envelope';

export type DbOrTrx = Knex | Knex.Transaction;

export function extractInsertId(result: unknown[]): number {
  const first = result[0];
  if (typeof first === 'number') {
    return first;
  }
  if (typeof first === 'object' && first !== null && 'id' in first) {
    return Number((first as { id: number | string }).id);
  }
  return Number(first ?? 0);
}

/**
 * Applies allowlisted sorting only (Rule 25 — prevents SQL injection via orderBy).
 */
export function applyAllowlistedSort(
  qb: Knex.QueryBuilder,
  sortBy: string | undefined,
  sortDir: 'asc' | 'desc' | undefined,
  allowedColumns: Readonly<Record<string, string>>,
  defaultColumn: string,
  defaultDir: 'asc' | 'desc' = 'desc'
): void {
  const column = (sortBy && allowedColumns[sortBy]) || defaultColumn;
  const dir = sortDir === 'asc' || sortDir === 'desc' ? sortDir : defaultDir;
  qb.orderBy(column, dir);
}

export async function paginateQuery<TRow, TDto>(
  baseQuery: Knex.QueryBuilder,
  page: number,
  pageSize: number,
  mapRow: (row: TRow) => TDto
): Promise<PaginatedResult<TDto>> {
  const safePage = Math.max(1, page);
  const safePageSize = Math.min(200, Math.max(1, pageSize));

  const countQuery = baseQuery.clone().clearSelect().clearOrder().count<{ cnt: string | number }>('* as cnt').first();
  const rowsQuery = baseQuery.clone().limit(safePageSize).offset((safePage - 1) * safePageSize);

  const [countRow, rawRows] = await Promise.all([countQuery, rowsQuery]);
  const total = Number(countRow?.cnt ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));

  return {
    rows: (rawRows as TRow[]).map(mapRow),
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages
  };
}
