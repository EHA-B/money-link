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
 * Escapes SQL LIKE wildcards (`\`, `%`, `_`) so user search input is treated literally.
 */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

/**
 * Applies allowlisted sorting only (prevents SQL injection via orderBy).
 * When `numericColumns` includes the resolved column on SQLite (where decimals are stored as TEXT),
 * orders by `CAST(col AS REAL)` so `'100.00'` sorts after `'20.00'`.
 */
export function applyAllowlistedSort(
  qb: Knex.QueryBuilder,
  sortBy: string | undefined,
  sortDir: 'asc' | 'desc' | undefined,
  allowedColumns: Readonly<Record<string, string>>,
  defaultColumn: string,
  defaultDir: 'asc' | 'desc' = 'desc',
  numericColumns?: ReadonlySet<string>
): void {
  const column = (sortBy && allowedColumns[sortBy]) || defaultColumn;
  const dir = sortDir === 'asc' || sortDir === 'desc' ? sortDir : defaultDir;
  const clientName = String((qb as unknown as { client?: { config?: { client?: unknown } } }).client?.config?.client ?? '').toLowerCase();
  if (numericColumns?.has(column) && clientName.includes('sqlite')) {
    qb.orderByRaw(`CAST(${column} AS REAL) ${dir === 'asc' ? 'ASC' : 'DESC'}`);
    return;
  }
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
