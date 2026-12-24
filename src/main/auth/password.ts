import crypto from 'node:crypto';

const SALT_BYTES = 16;
const KEY_LENGTH = 64;
const SCHEME = 'scrypt';
const DEFAULT_N = 16384;
const DEFAULT_R = 8;
const DEFAULT_P = 1;

function scryptDerive(
  plainPassword: string,
  salt: Buffer,
  keyLen: number,
  options: crypto.ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(plainPassword, salt, keyLen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

/**
 * Hashes a password with Node.js built-in crypto.scrypt, explicit cost parameters (N/r/p),
 * and a unique 16-byte random salt.
 * Format: scrypt$N=16384,r=8,p=1$<saltHex>$<hashHex>
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = await scryptDerive(plainPassword, salt, KEY_LENGTH, {
    N: DEFAULT_N,
    r: DEFAULT_R,
    p: DEFAULT_P
  });
  return `${SCHEME}$N=${DEFAULT_N},r=${DEFAULT_R},p=${DEFAULT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/**
 * Verifies a password in constant time using crypto.timingSafeEqual.
 * Supports both parameterized 4-part hashes and legacy 3-part scrypt hashes.
 */
export async function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts[0] !== SCHEME) {
    return false;
  }

  let N = DEFAULT_N;
  let r = DEFAULT_R;
  let p = DEFAULT_P;
  let saltHex: string | undefined;
  let hashHex: string | undefined;

  if (parts.length === 4) {
    const paramStr = parts[1] ?? '';
    const m = /^N=(\d+),r=(\d+),p=(\d+)$/.exec(paramStr);
    if (!m) return false;
    N = Number(m[1]);
    r = Number(m[2]);
    p = Number(m[3]);
    if (!Number.isInteger(N) || N < 1024 || !Number.isInteger(r) || r < 1 || !Number.isInteger(p) || p < 1) {
      return false;
    }
    saltHex = parts[2];
    hashHex = parts[3];
  } else if (parts.length === 3) {
    saltHex = parts[1];
    hashHex = parts[2];
  } else {
    return false;
  }

  if (!saltHex || !hashHex) {
    return false;
  }

  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  if (salt.length < SALT_BYTES || expected.length !== KEY_LENGTH) {
    return false;
  }

  try {
    const actual = await scryptDerive(plainPassword, salt, KEY_LENGTH, { N, r, p });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
