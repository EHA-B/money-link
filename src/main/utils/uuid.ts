import crypto from 'node:crypto';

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
