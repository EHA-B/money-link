import crypto from 'node:crypto';
import type { Knex } from 'knex';

export function generateUuid(): string {
  return crypto.randomUUID();
}

function dateStamp(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function randomCode(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i] ?? 0;
    out += alphabet[byte % alphabet.length];
  }
  return out;
}

export function generateTransferNumber(now = new Date()): string {
  return `TR-${dateStamp(now)}-${randomCode(6)}`;
}

export function generateTrackingNumber(now = new Date()): string {
  return `SH-${dateStamp(now)}-${randomCode(6)}`;
}

export function generateInvoiceNumber(now = new Date()): string {
  return `INV-${dateStamp(now)}-${randomCode(6)}`;
}

/**
 * Generates collision-free sequential document numbers inside a write transaction.
 * Format: TR-2026-00001 (or TR-B1-2026-00001 when app_settings.branch_code is set).
 */
export async function nextDocumentNumber(
  trx: Knex.Transaction,
  prefix: 'TR' | 'SH' | 'INV',
  now = new Date()
): Promise<string> {
  const year = now.getUTCFullYear();
  const nowIso = now.toISOString();

  await trx('document_sequences')
    .insert({
      prefix,
      year,
      last_number: 1,
      updated_at: nowIso
    })
    .onConflict(['prefix', 'year'])
    .merge({
      last_number: trx.raw('document_sequences.last_number + 1'),
      updated_at: nowIso
    });

  const row = await trx('document_sequences')
    .where({ prefix, year })
    .first<{ last_number: number | string }>();
  const seq = Number(row?.last_number ?? 1);

  const branchSetting = await trx('app_settings')
    .where({ key: 'branch_code' })
    .first<{ value: string }>();
  const branch = branchSetting?.value?.trim().toUpperCase();
  const padded = String(seq).padStart(5, '0');

  return branch ? `${prefix}-${branch}-${year}-${padded}` : `${prefix}-${year}-${padded}`;
}
