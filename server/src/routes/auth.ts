import { Router, type Request, type Response } from 'express';
import logger from '../utils/logger';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  clearAttempts,
  createPassword,
  createSession,
  deleteSession,
  hasPassword,
  isAuthDisabled,
  isPasswordFromEnv,
  registerAttempt,
  replacePassword,
  setupCodeMatches,
  setupNeedsCode,
  verifyPassword,
} from '../services/auth';
import {
  clearSessionCookie,
  hasValidSession,
  readSessionCookie,
  setSessionCookie,
} from '../middleware/apiAuth';

const router = Router();

/** `code` lets the UI show a translated message. */
function fail(res: Response, status: number, code: string, error: string): void {
  res.status(status).json({ success: false, code, error });
}

function isAcceptablePassword(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= MIN_PASSWORD_LENGTH &&
    value.length <= MAX_PASSWORD_LENGTH
  );
}

/** Answers with a 429 and returns true when this address has to wait. */
function isRateLimited(req: Request, res: Response): boolean {
  const wait = registerAttempt(req.ip ?? 'unknown');
  if (wait === 0) return false;
  logger.warn(`Too many sign-in attempts from ${req.ip}`);
  res.setHeader('Retry-After', String(wait));
  fail(res, 429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Wait a few minutes and try again.');
  return true;
}

function signIn(req: Request, res: Response): void {
  clearAttempts(req.ip ?? 'unknown');
  setSessionCookie(req, res, createSession());
  res.json({ success: true });
}

// GET /api/auth/status - What the web UI should show: setup, login or the app
router.get('/status', (req, res) => {
  const disabled = isAuthDisabled();
  const setupRequired = !disabled && !hasPassword();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    data: {
      authDisabled: disabled,
      setupRequired,
      setupCodeRequired: setupRequired && setupNeedsCode(req.headers.host),
      authenticated: disabled || hasValidSession(req, res),
      passwordFromEnv: isPasswordFromEnv(),
    },
  });
});

// POST /api/auth/setup - Create the first password
router.post('/setup', async (req, res) => {
  const { password, code } = req.body ?? {};
  if (hasPassword()) {
    fail(res, 409, 'ALREADY_SET_UP', 'A password has already been set. Sign in instead.');
    return;
  }
  if (isRateLimited(req, res)) return;
  if (setupNeedsCode(req.headers.host) && !setupCodeMatches(code)) {
    fail(res, 403, 'INVALID_SETUP_CODE', 'That setup code is wrong. It is in the Prunerr container log.');
    return;
  }
  if (!isAcceptablePassword(password)) {
    fail(res, 400, 'INVALID_PASSWORD', `Use between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`);
    return;
  }
  if (!(await createPassword(password))) {
    fail(res, 409, 'ALREADY_SET_UP', 'A password has already been set. Sign in instead.');
    return;
  }
  logger.info(`Password created from ${req.ip}`);
  signIn(req, res);
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { password } = req.body ?? {};
  if (isRateLimited(req, res)) return;
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH || !(await verifyPassword(password))) {
    logger.warn(`Failed sign-in from ${req.ip}`);
    fail(res, 401, 'WRONG_PASSWORD', 'Wrong password.');
    return;
  }
  signIn(req, res);
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  deleteSession(readSessionCookie(req));
  clearSessionCookie(req, res);
  res.json({ success: true });
});

// PUT /api/auth/password - Change it, and sign out every other browser
router.put('/password', async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (isPasswordFromEnv()) {
    fail(res, 409, 'PASSWORD_FROM_ENV', 'The password is set by PRUNERR_PASSWORD.');
    return;
  }
  if (isRateLimited(req, res)) return;
  if (
    typeof currentPassword !== 'string' ||
    currentPassword.length > MAX_PASSWORD_LENGTH ||
    !(await verifyPassword(currentPassword))
  ) {
    // Not a 401: the session is fine, and the UI treats 401 as signed out.
    fail(res, 403, 'WRONG_PASSWORD', 'The current password is wrong.');
    return;
  }
  if (!isAcceptablePassword(newPassword)) {
    fail(res, 400, 'INVALID_PASSWORD', `Use between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`);
    return;
  }
  await replacePassword(newPassword);
  logger.info('Password changed');
  signIn(req, res);
});

export default router;
