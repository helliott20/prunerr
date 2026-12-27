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
  verifyPassword,
} from '../services/auth';
import {
  DEFAULT_NETWORKS,
  TAILSCALE_NETWORKS,
  accessFromEnv,
  clientAddress,
  envStillNeeded,
  getAccessRule,
  isAccessChosen,
  offeredTrust,
  parseNetworks,
  saveAccessRule,
  setupState,
  usesEnv,
  withShorthand,
} from '../services/localAccess';
import {
  clearSessionCookie,
  hasValidSession,
  isLetInLocally,
  mayChooseAccess,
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
  const local = !disabled && isLetInLocally(req) && (isAccessChosen() || mayChooseAccess(req));
  const env = accessFromEnv();
  const authenticated = disabled || local || hasValidSession(req, res);
  const setupRequired = !authenticated && !hasPassword();
  const setup = setupRequired ? setupState(req) : null;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    data: {
      authDisabled: disabled,
      authenticated,
      setupRequired,
      // Shown for typing in on another device, so in its shortest form.
      ...(setup && {
        setup: { ...setup, trust: setup.trust && { ...setup.trust, networks: withShorthand(setup.trust.networks) } },
      }),
      // How the login is set up is only for those already in.
      ...(authenticated && {
        passwordSet: hasPassword(),
        passwordFromEnv: isPasswordFromEnv(),
        localAccess: local,
        access: getAccessRule(),
        accessFromEnv: { mode: env.mode !== undefined, networks: env.networks !== undefined },
        defaultNetworks: DEFAULT_NETWORKS,
        tailscaleNetworks: TAILSCALE_NETWORKS,
        trust: disabled || local ? null : offeredTrust(req),
        choiceNeeded: !disabled && !isAccessChosen(),
        usesEnv: usesEnv(),
        envNeeded: disabled ? [] : envStillNeeded(),
        clientAddress: clientAddress(req),
      }),
    },
  });
});

// POST /api/auth/setup - First-time setup, by whoever setupState allows: create
// the password, or with `trustConnection` let connections like this one in.
router.post('/setup', async (req, res) => {
  const { password, trustConnection } = req.body ?? {};
  if (hasPassword()) {
    fail(res, 409, 'ALREADY_SET_UP', 'A password has already been set. Sign in instead.');
    return;
  }
  if (isRateLimited(req, res)) return;
  const setup = setupState(req);
  if (!setup.allowed) {
    fail(res, 403, 'SETUP_NOT_ALLOWED', 'Prunerr can not be set up from this connection. Open it from its own network, or set PRUNERR_PASSWORD.');
    return;
  }
  if (trustConnection === true) {
    if (!setup.trust) {
      fail(res, 409, 'PASSWORD_NEEDED', 'This connection needs a password.');
      return;
    }
    const networks = [...getAccessRule().networks, ...setup.trust.networks];
    saveAccessRule({ mode: 'local', networks });
    logger.info(`Connections through ${setup.trust.networks.join(', ')} let in without a password (chosen from ${req.ip})`);
    res.json({ success: true });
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

// PUT /api/auth/access - Who is asked for the password
router.put('/access', (req, res) => {
  const { mode, networks } = req.body ?? {};
  if (mode !== 'local' && mode !== 'always') {
    fail(res, 400, 'INVALID_MODE', 'mode must be "local" or "always".');
    return;
  }
  if (mode === 'always' && !hasPassword()) {
    fail(res, 409, 'PASSWORD_NEEDED', 'Create a password first.');
    return;
  }
  const parsed = parseNetworks(networks);
  if ('invalid' in parsed) {
    fail(res, 400, 'INVALID_NETWORK', `Not a usable network: "${parsed.invalid}". Use a form like 192.168.1.0/24.`);
    return;
  }
  const env = accessFromEnv();
  if ((env.mode && env.mode !== mode) || (env.networks && env.networks.join() !== parsed.networks.join())) {
    fail(res, 409, 'ACCESS_FROM_ENV', 'This is set by the environment. Change it there.');
    return;
  }
  saveAccessRule({ mode, networks: parsed.networks });
  logger.info(`Password now asked ${mode === 'always' ? 'everywhere' : `outside ${parsed.networks.join(', ')}`} (changed from ${req.ip})`);
  res.json({ success: true });
});

export default router;
