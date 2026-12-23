import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);
const SALT_BYTES = 16;
const KEY_LENGTH = 64;
const SCHEME = 'scrypt';

/**
 * Hashes a password with Node.js built-in crypto.scrypt + unique 16-byte random salt (Rule 21).
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = (await scryptAsync(plainPassword, salt, KEY_LENGTH)) as Buffer;
  return `${SCHEME}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/**
 * Verifies a password in constant time using crypto.timingSafeEqual.
 */
export async function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== SCHEME) {
    return false;
  }
  const saltHex = parts[1];
  const hashHex = parts[2];
  if (!saltHex || !hashHex) {
    return false;
  }

  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  if (salt.length < SALT_BYTES || expected.length !== KEY_LENGTH) {
    return false;
  }

  const actual = (await scryptAsync(plainPassword, salt, KEY_LENGTH)) as Buffer;
  return crypto.timingSafeEqual(expected, actual);
}
