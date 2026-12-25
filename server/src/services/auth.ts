import crypto from 'crypto';
import { isIP } from 'net';
import { getDatabase } from '../db';
import logger from '../utils/logger';

/**
 * The web UI login: one password, and the browser sessions it opens.
 *
 * Both live in their own tables rather than in `settings`, so no settings
 * endpoint, export or import can read or replace them.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 256;

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** A session in use is extended once it is this old, not on every request. */
const SESSION_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

/** AUTH_DISABLED=true: a reverse proxy in front of Prunerr does the login. */
export function isAuthDisabled(): boolean {
  const value = process.env['AUTH_DISABLED']?.trim().toLowerCase();
  return value === 'true' || value === '1';
}

/** PRUNERR_PASSWORD, which sets the password and locks it in the UI. */
function envPassword(): string | undefined {
  return process.env['PRUNERR_PASSWORD'] || undefined;
}

export function isPasswordFromEnv(): boolean {
  return envPassword() !== undefined;
}

// ---------------------------------------------------------------------------
// Password
// ---------------------------------------------------------------------------

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, SCRYPT, (error, key) =>
      error ? reject(error) : resolve(key)
    );
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

function storedHash(): string | null {
  const row = getDatabase()
    .prepare<[], { password_hash: string }>('SELECT password_hash FROM auth_password WHERE id = 1')
    .get();
  return row?.password_hash ?? null;
}

export function hasPassword(): boolean {
  return storedHash() !== null;
}

export async function verifyPassword(password: string): Promise<boolean> {
  const [scheme, salt, key] = (storedHash() ?? '').split(':');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'hex');
  const actual = await derive(password, Buffer.from(salt, 'hex'));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * Set the first password. Returns false when one already exists, including
 * when another request got there while this one was still hashing.
 */
export async function createPassword(password: string): Promise<boolean> {
  const hash = await hashPassword(password);
  const result = getDatabase()
    .prepare('INSERT OR IGNORE INTO auth_password (id, password_hash) VALUES (1, ?)')
    .run(hash);
  return result.changes > 0;
}

/** Replace the password and sign every browser out. */
export async function replacePassword(password: string): Promise<void> {
  const hash = await hashPassword(password);
  const db = getDatabase();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO auth_password (id, password_hash) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash, updated_at = datetime('now')`
    ).run(hash);
    db.prepare('DELETE FROM auth_sessions').run();
  })();
}

/** Apply PRUNERR_PASSWORD at startup, and say what state the login is in. */
export async function initializeAuth(): Promise<void> {
  if (isAuthDisabled()) {
    logger.warn(
      'AUTH_DISABLED is set: anyone who can reach this port has full control. Only use it behind a reverse proxy that handles login.'
    );
    return;
  }

  const password = envPassword();
  if (password) {
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      throw new Error(
        `PRUNERR_PASSWORD must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`
      );
    }
    if (!(await verifyPassword(password))) {
      await replacePassword(password);
      logger.info('Password set from PRUNERR_PASSWORD');
    }
  } else if (!hasPassword()) {
    logger.warn('No password set yet. Open Prunerr in your browser to create one.');
    logger.warn(`If Prunerr asks for a setup code, use: ${getSetupCode()}`);
  }
}

// ---------------------------------------------------------------------------
// First-time setup
// ---------------------------------------------------------------------------

let setupCode: string | null = null;

/** Printed in the log. Proves whoever is setting the password runs the server. */
export function getSetupCode(): string {
  setupCode ??= crypto.randomBytes(5).toString('hex');
  return setupCode;
}

export function setupCodeMatches(provided: unknown): boolean {
  return typeof provided === 'string' && safeEqual(provided.trim().toLowerCase(), getSetupCode());
}

function isPrivateIp(address: string): boolean {
  if (isIP(address) === 4) {
    const [a = 0, b = 0] = address.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127) // CGNAT range, used by Tailscale
    );
  }
  return /^(::1$|f[cd]|fe[89ab])/i.test(address);
}

const LOCAL_SUFFIXES = ['.local', '.localhost', '.lan', '.home', '.internal', '.home.arpa'];

/**
 * Whether setup needs the code from the log. It does unless the browser is
 * on a name that only means something on a private network. Otherwise a
 * stranger could claim an install that is reachable from the internet, and a
 * website could point its own domain at a LAN address (DNS rebinding) and
 * claim one that isn't.
 */
export function setupNeedsCode(hostHeader: string | undefined): boolean {
  let host: string;
  try {
    host = new URL(`http://${hostHeader ?? ''}`).hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  } catch {
    return true;
  }
  if (isIP(host)) return !isPrivateIp(host);
  return host.includes('.') && !LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/** Only the hash is stored, so a copy of the database can't be used to sign in. */
function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(now: number = Date.now()): string {
  const db = getDatabase();
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO auth_sessions (token_hash, expires_at) VALUES (?, ?)').run(
    hashToken(token),
    now + SESSION_TTL_MS
  );
  return token;
}

/** Check a session, and extend it when due. `renewed` means re-send the cookie. */
export function checkSession(
  token: string | undefined,
  now: number = Date.now()
): { valid: boolean; renewed: boolean } {
  if (!token) return { valid: false, renewed: false };
  const db = getDatabase();
  const hash = hashToken(token);
  const row = db
    .prepare<[string], { expires_at: number }>('SELECT expires_at FROM auth_sessions WHERE token_hash = ?')
    .get(hash);
  if (!row || row.expires_at <= now) return { valid: false, renewed: false };

  const renewed = row.expires_at - now < SESSION_TTL_MS - SESSION_RENEW_AFTER_MS;
  if (renewed) {
    db.prepare('UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?').run(now + SESSION_TTL_MS, hash);
  }
  return { valid: true, renewed };
}

export function deleteSession(token: string | undefined): void {
  if (token) getDatabase().prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hashToken(token));
}

// ---------------------------------------------------------------------------
// Attempt limit
// ---------------------------------------------------------------------------

const ATTEMPT_WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const MAX_TRACKED = 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

/**
 * Count an attempt before the password is checked, so parallel guesses can't
 * slip past the limit. Returns how many seconds to wait, or 0 to go ahead.
 */
export function registerAttempt(address: string, now: number = Date.now()): number {
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= now) attempts.delete(key);
  }
  const entry = attempts.get(address) ?? { count: 0, resetAt: now + ATTEMPT_WINDOW_MS };
  if (entry.count >= MAX_ATTEMPTS) return Math.ceil((entry.resetAt - now) / 1000);
  entry.count += 1;
  if (!attempts.has(address) && attempts.size >= MAX_TRACKED) {
    attempts.delete(attempts.keys().next().value as string);
  }
  attempts.set(address, entry);
  return 0;
}

export function clearAttempts(address: string): void {
  attempts.delete(address);
}

// ---------------------------------------------------------------------------

/** Constant-time string compare. Hashing first hides the length too. */
export function safeEqual(a: string, b: string): boolean {
  const digest = (s: string) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}
