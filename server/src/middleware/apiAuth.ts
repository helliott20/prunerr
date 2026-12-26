import type { CookieOptions, NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import settingsRepo from '../db/repositories/settings';
import logger from '../utils/logger';
import { SESSION_TTL_MS, checkSession, hasPassword, isAuthDisabled, safeEqual } from '../services/auth';
import { hasLocalAccess, isAccessChosen } from '../services/localAccess';

const API_KEY_SETTING = 'api_key';

let cachedApiKey: string | null = null;

/**
 * Ensure an API key exists in the database.
 * Called once at startup and lazily on first request.
 */
export function ensureApiKey(): string {
  const existing = settingsRepo.getValue(API_KEY_SETTING);
  if (existing) {
    cachedApiKey = existing;
    return existing;
  }

  const newKey = crypto.randomBytes(32).toString('hex');
  settingsRepo.set({ key: API_KEY_SETTING, value: newKey });
  cachedApiKey = newKey;
  logger.info('Generated new API key for external access');
  return newKey;
}

/**
 * Get the current API key (from cache, DB, or env override).
 */
export function getApiKey(): string {
  const envKey = process.env['PRUNERR_API_KEY'];
  if (envKey) {
    return envKey;
  }

  if (cachedApiKey) {
    return cachedApiKey;
  }

  return ensureApiKey();
}

/**
 * Clear the cached key so the next call reads from DB.
 */
export function clearApiKeyCache(): void {
  cachedApiKey = null;
}

export const SESSION_COOKIE = 'prunerr_session';

export function readSessionCookie(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === SESSION_COOKIE) return value.join('=');
  }
  return undefined;
}

function cookieOptions(req: Request): CookieOptions {
  // Only decides the Secure flag, so a forged header can't gain anything.
  const forwarded = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim();
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure || forwarded === 'https',
    path: '/',
  };
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_TTL_MS });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions(req));
}

/**
 * Whether a browser sent this request from a page that isn't Prunerr's own.
 *
 * SameSite cookies don't cover this alone: another app on the same host but a
 * different port counts as the same site. Browsers set these headers and
 * pages can't change them. Anything that isn't a browser sends neither, and
 * still has to get past the login.
 */
export function isFromAnotherSite(req: Request): boolean {
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite) return fetchSite !== 'same-origin' && fetchSite !== 'none';

  // Browsers leave Sec-Fetch-Site out over plain http, but not Origin.
  const origin = req.headers['origin'];
  if (!origin) return false;
  try {
    const { host } = new URL(origin);
    return host !== req.headers['host'] && host !== req.headers['x-forwarded-host'];
  } catch {
    return true; // "null", from a sandboxed page or a local file
  }
}

export function hasValidApiKey(req: Request): boolean {
  const provided = req.headers['x-api-key'];
  return typeof provided === 'string' && provided !== '' && safeEqual(provided, getApiKey());
}

/** Reachable without signing in: container health checks and the login itself. */
const PUBLIC_PATHS = new Set([
  '/health',
  '/health/ping',
  '/health/live',
  '/health/ready',
  '/health/version',
  '/auth/status',
  '/auth/setup',
  '/auth/login',
  '/auth/logout',
]);

/** Whether the request carries a valid session, renewing its cookie when due. */
export function hasValidSession(req: Request, res: Response): boolean {
  const token = readSessionCookie(req);
  const { valid, renewed } = checkSession(token);
  if (renewed && token) setSessionCookie(req, res, token);
  return valid;
}

/**
 * Whether this request may skip the password because of where it came from.
 * No cookie is involved, so reads have to come from Prunerr's own pages too.
 */
export function isLetInLocally(req: Request): boolean {
  return !isFromAnotherSite(req) && hasLocalAccess(req);
}

/**
 * Whether this visitor may answer who has to sign in, which nobody has done
 * yet, without having signed in. That is someone on the local network, and
 * only while there is no password: with one, signing in shows it's the owner.
 */
export function mayChooseAccess(req: Request): boolean {
  return !isAccessChosen() && !hasPassword() && isLetInLocally(req);
}

/**
 * Whether a request without an API key has full access. Being on the local
 * network is enough only once somebody has chosen that.
 */
export function isSignedIn(req: Request, res: Response): boolean {
  return isAuthDisabled() || hasValidSession(req, res) || (isAccessChosen() && isLetInLocally(req));
}

/**
 * Authentication for every /api route.
 *
 * - Scripts and other apps send the API key in X-Api-Key.
 * - The web UI has a session cookie from signing in.
 * - Devices on the local network need neither, if the owner has chosen that.
 *   Until somebody has chosen, all they can do is choose.
 * - AUTH_DISABLED=true skips both, for installs behind a login proxy.
 *
 * Everything else gets a 401. Without an API key, a request that changes
 * something must also come from Prunerr's own pages.
 */
export function apiAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.headers['x-api-key']) {
    if (hasValidApiKey(req)) {
      next();
      return;
    }
    logger.warn(`API auth: invalid API key from ${req.ip} for ${req.method} ${req.path}`);
    res.status(401).json({ success: false, error: 'Invalid API key.' });
    return;
  }

  const readOnly = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  if (!readOnly && isFromAnotherSite(req)) {
    logger.warn(`API auth: blocked ${req.method} ${req.path} sent by another site (${req.headers['origin'] ?? 'unknown'})`);
    res.status(403).json({ success: false, error: 'Requests from other websites are not allowed.' });
    return;
  }

  if (PUBLIC_PATHS.has(req.path) || isSignedIn(req, res)) {
    next();
    return;
  }

  if (mayChooseAccess(req)) {
    if (req.method === 'PUT' && req.path === '/auth/access') {
      next();
      return;
    }
    res.status(401).json({
      success: false,
      error: 'Open Prunerr in a browser and choose who has to sign in, or set PRUNERR_ASK_PASSWORD.',
      code: 'CHOICE_NEEDED',
    });
    return;
  }

  res.status(401).json({
    success: false,
    error: 'Sign in, or send your API key in the X-Api-Key header.',
    code: 'AUTH_REQUIRED',
  });
}
