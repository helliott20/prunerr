import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import http, { type Server } from 'http';
import fs from 'fs';
import express from 'express';

const { tmpDbPath } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return { tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-auth-test-${process.pid}-${Date.now()}.db`) };
});

vi.mock('../../config', () => ({
  default: { dbPath: tmpDbPath, nodeEnv: 'test' },
  isServiceConfigured: () => false,
}));
vi.mock('../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { initializeDatabase, closeDatabase, getDatabase } from '../../db/index';
import { apiAuthMiddleware, getApiKey } from '../../middleware/apiAuth';
import {
  SESSION_TTL_MS,
  checkSession,
  clearAttempts,
  createSession,
  initializeAuth,
} from '../../services/auth';
import {
  DEFAULT_NETWORKS,
  SETUP_WINDOW_MS,
  TAILSCALE_NETWORKS,
  openSetupWindow,
  saveAccessRule,
} from '../../services/localAccess';
import authRouter from '../auth';

const PASSWORD = 'correct horse';
let server: Server;
let port: number;

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: { code?: string; data?: Record<string, unknown> };
}

/** http.request rather than fetch, which won't let a test set Host or Origin. */
function call(method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers: { 'content-type': 'application/json', ...headers } },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text ? JSON.parse(text) : {} }));
      }
    );
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function setUpAndSignIn(): Promise<string> {
  const res = await call('POST', '/api/auth/setup', {}, { password: PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

const cookieFrom = (res: Reply) => res.headers['set-cookie']![0]!.split(';')[0]!;

beforeAll(async () => {
  initializeDatabase();
  const app = express();
  app.use('/api', apiAuthMiddleware);
  app.use('/api/auth', express.json(), authRouter);
  app.all('/api/thing', (_req, res) => void res.json({ success: true }));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  port = (server.address() as { port: number }).port;
});

beforeEach(() => {
  getDatabase().exec('DELETE FROM auth_password; DELETE FROM auth_sessions; DELETE FROM auth_access;');
  // These tests connect from 127.0.0.1, which the default rule lets in.
  saveAccessRule({ mode: 'always', networks: DEFAULT_NETWORKS });
  clearAttempts('127.0.0.1');
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDatabase();
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(tmpDbPath + suffix, { force: true });
});

describe('API access', () => {
  it('refuses a request with no credentials, before and after setup', async () => {
    expect((await call('GET', '/api/thing')).status).toBe(401);
    await setUpAndSignIn();
    expect((await call('GET', '/api/thing')).status).toBe(401);
  });

  it('is not fooled by headers that claim to be the web UI', async () => {
    const headers = { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', accept: 'application/json' };
    expect((await call('GET', '/api/thing', headers)).status).toBe(401);
  });

  it.each(['/api/THING', '/api/thing/', '/api//thing', '/api/auth/status/../../thing', '/api/auth/password'])(
    'refuses %s',
    async (path) => {
      expect((await call('PUT', path, {}, {})).status).toBe(401);
    }
  );

  it('accepts the right API key only', async () => {
    expect((await call('POST', '/api/thing', { 'x-api-key': getApiKey() })).status).toBe(200);
    expect((await call('POST', '/api/thing', { 'x-api-key': 'wrong' })).status).toBe(401);
  });

  it('accepts a session until it is signed out', async () => {
    const cookie = await setUpAndSignIn();
    expect((await call('POST', '/api/thing', { cookie })).status).toBe(200);
    await call('POST', '/api/auth/logout', { cookie });
    expect((await call('GET', '/api/thing', { cookie })).status).toBe(401);
  });

  it('lets everything in with AUTH_DISABLED, except other websites', async () => {
    vi.stubEnv('AUTH_DISABLED', 'true');
    expect((await call('POST', '/api/thing')).status).toBe(200);
    expect((await call('POST', '/api/thing', { origin: 'https://evil.example' })).status).toBe(403);
  });
});

describe('requests from other websites', () => {
  it.each([
    [{ origin: 'https://evil.example' }],
    [{ origin: 'null' }],
    [{ origin: 'http://127.0.0.1:1' }], // same host, another app's port
    [{ 'sec-fetch-site': 'same-site' }],
    [{ 'sec-fetch-site': 'cross-site' }],
  ])('blocks a change even with a session: %o', async (headers) => {
    const cookie = await setUpAndSignIn();
    expect((await call('POST', '/api/thing', { cookie, ...(headers as Record<string, string>) })).status).toBe(403);
  });

  it('allows its own pages, directly and through a proxy that rewrites Host', async () => {
    const cookie = await setUpAndSignIn();
    expect((await call('POST', '/api/thing', { cookie, origin: `http://127.0.0.1:${port}` })).status).toBe(200);
    expect(
      (await call('POST', '/api/thing', { cookie, origin: 'https://prunerr.me', 'x-forwarded-host': 'prunerr.me' })).status
    ).toBe(200);
  });

  it('cannot create the password', async () => {
    const res = await call('POST', '/api/auth/setup', { origin: 'https://evil.example' }, { password: PASSWORD });
    expect(res.status).toBe(403);
  });
});

describe('setup', () => {
  it('works once', async () => {
    await setUpAndSignIn();
    const again = await call('POST', '/api/auth/setup', {}, { password: 'another password' });
    expect(again.body.code).toBe('ALREADY_SET_UP');
  });

  it('lets only one of two simultaneous requests win', async () => {
    const results = await Promise.all(
      ['first password', 'second password'].map((password) => call('POST', '/api/auth/setup', {}, { password }))
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('refuses a short password', async () => {
    expect((await call('POST', '/api/auth/setup', {}, { password: 'short' })).body.code).toBe('INVALID_PASSWORD');
  });

});

describe('setting up over Tailscale and the like', () => {
  const TAILSCALE = { 'x-forwarded-for': '100.101.102.103' };
  const status = async (headers: Record<string, string>) => (await call('GET', '/api/auth/status', headers)).body.data!;
  const setup = (headers: Record<string, string>, body: unknown) => call('POST', '/api/auth/setup', headers, body);
  const close = () => openSetupWindow(Date.now() - SETUP_WINDOW_MS);

  beforeEach(() => {
    getDatabase().exec('DELETE FROM auth_access');
    openSetupWindow();
  });

  it('lets the connection in with one answer, and nobody else', async () => {
    expect((await call('GET', '/api/thing', TAILSCALE)).status).toBe(401);
    expect(await status(TAILSCALE)).toEqual({
      authDisabled: false,
      authenticated: false,
      setupRequired: true,
      setup: { allowed: true, restartHelps: false, trust: { networks: ['tailscale'], kinds: ['tailscale'] } },
    });
    expect((await setup(TAILSCALE, { trustConnection: true })).status).toBe(200);
    expect((await call('GET', '/api/thing', TAILSCALE)).status).toBe(200);
    expect(await status(TAILSCALE)).toMatchObject({ choiceNeeded: false, localAccess: true });
    expect((await call('GET', '/api/thing', { 'x-forwarded-for': '203.0.113.9' })).status).toBe(401);
    expect((await call('GET', '/api/thing', { ...TAILSCALE, host: 'evil.example' })).status).toBe(401);
  });

  it('can create a password instead', async () => {
    const res = await setup(TAILSCALE, { password: PASSWORD });
    expect((await call('GET', '/api/thing', { ...TAILSCALE, cookie: cookieFrom(res) })).status).toBe(200);
    expect((await call('GET', '/api/thing', TAILSCALE)).status).toBe(401);
  });

  it('asks for a restart when it is too late', async () => {
    close();
    expect((await status(TAILSCALE))['setup']).toMatchObject({ allowed: false, restartHelps: true });
    expect((await setup(TAILSCALE, { trustConnection: true })).body.code).toBe('SETUP_NOT_ALLOWED');
    expect((await setup(TAILSCALE, { password: PASSWORD })).body.code).toBe('SETUP_NOT_ALLOWED');
    openSetupWindow();
    expect((await setup(TAILSCALE, { trustConnection: true })).status).toBe(200);
  });

  it('is over once somebody has chosen, however often it restarts', async () => {
    saveAccessRule({ mode: 'local', networks: DEFAULT_NETWORKS });
    expect((await status(TAILSCALE))['setup']).toMatchObject({ allowed: false, restartHelps: false });
    expect((await setup(TAILSCALE, { password: PASSWORD })).body.code).toBe('SETUP_NOT_ALLOWED');
  });

  it.each([
    [{ 'x-forwarded-for': '203.0.113.9' }],
    [{ 'x-forwarded-for': '100.101.102.103, 203.0.113.9' }],
    [{ 'x-forwarded-for': '100.101.102.103', 'x-real-ip': '203.0.113.9' }],
    [{ 'x-forwarded-proto': 'https' }], // a proxy that doesn't name its visitor
    [{ host: '203.0.113.1:3000' }],
    [{ host: 'evil.example' }], // DNS rebinding
    [{ ...TAILSCALE, host: 'evil.example', origin: 'http://evil.example' }],
    [{ ...TAILSCALE, 'x-forwarded-host': 'evil.example' }],
    [{ ...TAILSCALE, host: 'evil.ts.net.example' }],
    [{ ...TAILSCALE, origin: 'https://evil.example' }],
  ])('never works for a stranger or another website: %o', async (headers) => {
    for (const body of [{ password: PASSWORD }, { trustConnection: true }]) {
      expect((await setup(headers as Record<string, string>, body)).status).toBe(403);
    }
    expect((await call('GET', '/api/thing', headers as Record<string, string>)).status).toBe(401);
  });

  it('works by a ts.net name, and says what a Headscale domain needs', async () => {
    const magic = { ...TAILSCALE, host: 'tower.tail1234.ts.net' };
    const own = { ...TAILSCALE, host: 'tower.hs.example.com' };
    expect((await status(own))['setup']).toEqual({
      allowed: false,
      restartHelps: false,
      trust: { networks: ['tailscale', 'tower.hs.example.com'], kinds: ['tailscale', 'name'] },
    });
    expect((await setup(magic, { trustConnection: true })).status).toBe(200);
    expect((await call('GET', '/api/thing', magic)).status).toBe(200);
    expect((await call('GET', '/api/thing', own)).status).toBe(401);
  });

  it('leaves the choice to the environment when that has made it', async () => {
    vi.stubEnv('PRUNERR_ASK_PASSWORD', 'everywhere');
    expect((await status(TAILSCALE))['setup']).toMatchObject({ allowed: true, trust: null });
    expect((await setup(TAILSCALE, { trustConnection: true })).body.code).toBe('PASSWORD_NEEDED');
    expect((await setup(TAILSCALE, { password: PASSWORD })).status).toBe(200);
  });

  it('offers the same in Settings to someone who signed in', async () => {
    const own = { ...TAILSCALE, host: 'tower.hs.example.com' };
    await setup({}, { password: PASSWORD });
    const cookie = cookieFrom(await call('POST', '/api/auth/login', own, { password: PASSWORD }));
    const { trust } = (await status({ ...own, cookie })) as { trust: { networks: string[] } };
    expect(trust.networks).toEqual([...TAILSCALE_NETWORKS, 'tower.hs.example.com']);
    const access = { mode: 'local', networks: [...DEFAULT_NETWORKS, ...trust.networks] };
    expect((await call('PUT', '/api/auth/access', { ...own, cookie }, access)).status).toBe(200);
    expect(await status(own)).toMatchObject({ localAccess: true, trust: null });
  });
});

describe('access without a password from the local network', () => {
  const PUBLIC_HOST = { host: 'prunerr.example.com' };
  const saveAccess = (body: unknown, headers = {}) => call('PUT', '/api/auth/access', headers, body);

  beforeEach(() => getDatabase().exec('DELETE FROM auth_access'));

  it('only lets anyone in once somebody has chosen that', async () => {
    expect((await call('GET', '/api/thing')).body.code).toBe('CHOICE_NEEDED');
    expect((await call('POST', '/api/thing')).status).toBe(401);
    expect((await call('GET', '/api/thing', { 'x-api-key': getApiKey() })).status).toBe(200);
    expect((await call('GET', '/api/auth/status')).body.data).toMatchObject({
      authenticated: true,
      setupRequired: false,
      passwordSet: false,
      choiceNeeded: true,
      clientAddress: '127.0.0.1',
    });
    expect((await saveAccess({ mode: 'local', networks: DEFAULT_NETWORKS }, PUBLIC_HOST)).status).toBe(401);
    expect((await saveAccess({ mode: 'local', networks: DEFAULT_NETWORKS })).status).toBe(200);
    expect((await call('POST', '/api/thing')).status).toBe(200);
    expect((await call('GET', '/api/thing', PUBLIC_HOST)).status).toBe(401);
    expect((await call('GET', '/api/thing', { 'x-forwarded-for': '203.0.113.9' })).status).toBe(401);
  });

  it('lets the environment choose', async () => {
    vi.stubEnv('PRUNERR_ASK_PASSWORD', 'outside');
    expect((await call('GET', '/api/thing')).status).toBe(200);
  });

  it('needs the password to choose once there is one', async () => {
    const cookie = await setUpAndSignIn();
    expect((await call('GET', '/api/auth/status')).body.data).toMatchObject({ authenticated: false, setupRequired: false });
    expect((await saveAccess({ mode: 'local', networks: DEFAULT_NETWORKS })).status).toBe(401);
    expect((await saveAccess({ mode: 'local', networks: DEFAULT_NETWORKS }, { cookie })).status).toBe(200);
    expect((await call('GET', '/api/thing')).status).toBe(200);
  });

  it('is not for pages from other websites, not even to read', async () => {
    saveAccessRule({ mode: 'local', networks: DEFAULT_NETWORKS });
    expect((await call('GET', '/api/thing', { origin: 'http://127.0.0.1:1' })).status).toBe(401);
    expect((await call('GET', '/api/thing', { 'sec-fetch-site': 'cross-site' })).status).toBe(401);
    expect((await call('POST', '/api/thing', { origin: 'https://evil.example' })).status).toBe(403);
    // DNS rebinding: the page's own domain now points here, so Origin and Host agree.
    const rebound = { host: 'evil.example', origin: 'http://evil.example' };
    expect((await call('GET', '/api/thing', rebound)).status).toBe(401);
    expect((await call('POST', '/api/thing', rebound)).status).toBe(401);
  });

  it('creates the first password, which outsiders cannot', async () => {
    expect((await call('POST', '/api/auth/setup', PUBLIC_HOST, { password: PASSWORD })).body.code).toBe('SETUP_NOT_ALLOWED');
    expect((await call('POST', '/api/auth/setup', {}, { password: PASSWORD })).status).toBe(200);
    expect((await call('POST', '/api/auth/login', PUBLIC_HOST, { password: PASSWORD })).status).toBe(200);
  });

  it('can be switched off once there is a password', async () => {
    const always = { mode: 'always', networks: DEFAULT_NETWORKS };
    expect((await saveAccess(always)).body.code).toBe('PASSWORD_NEEDED');
    const cookie = await setUpAndSignIn();
    expect((await saveAccess(always, { cookie })).status).toBe(200);
    expect((await call('GET', '/api/thing')).status).toBe(401);
  });

  it('can be limited to some networks', async () => {
    expect((await saveAccess({ mode: 'local', networks: ['0.0.0.0/0'] })).body.code).toBe('INVALID_NETWORK');
    expect((await saveAccess({ mode: 'local', networks: ['192.168.1.0/24'] })).status).toBe(200);
    expect((await call('GET', '/api/thing')).status).toBe(401);
    expect((await saveAccess({ mode: 'local', networks: DEFAULT_NETWORKS })).status).toBe(401);
  });
});

describe('choosing who needs the password', () => {
  const status = async (headers = {}) => (await call('GET', '/api/auth/status', headers)).body.data!;
  const save = (body: unknown) => call('PUT', '/api/auth/access', {}, body);
  const custom = ['127.0.0.0/8', '192.168.1.0/24'];

  beforeEach(() => getDatabase().exec('DELETE FROM auth_access'));

  it('is asked once', async () => {
    expect(await status()).toMatchObject({ choiceNeeded: true, usesEnv: false, envNeeded: [] });
    await save({ mode: 'local', networks: DEFAULT_NETWORKS });
    expect(await status()).toMatchObject({ choiceNeeded: false, envNeeded: [] });
    expect(await status({ host: 'prunerr.example.com' })).not.toHaveProperty('choiceNeeded');
  });

  it('is not asked when the environment decides, which wins and locks it', async () => {
    saveAccessRule({ mode: 'always', networks: DEFAULT_NETWORKS });
    vi.stubEnv('PRUNERR_ASK_PASSWORD', 'outside');
    vi.stubEnv('PRUNERR_LOCAL_NETWORKS', custom.join(', '));
    expect(await status()).toMatchObject({
      choiceNeeded: false,
      access: { mode: 'local', networks: custom },
      accessFromEnv: { mode: true, networks: true },
    });
    expect((await save({ mode: 'local', networks: DEFAULT_NETWORKS })).body.code).toBe('ACCESS_FROM_ENV');
    expect((await save({ mode: 'always', networks: custom })).status).toBe(409);
  });

  it('can ask everywhere from the environment before there is a password', async () => {
    vi.stubEnv('PRUNERR_ASK_PASSWORD', 'everywhere');
    expect((await call('GET', '/api/thing')).status).toBe(401);
    expect(await status()).toMatchObject({ authenticated: false, setupRequired: true });
    await setUpAndSignIn();
  });

  it('reminds an install run from the environment until the variables are there', async () => {
    vi.stubEnv('CONFIG_FROM_ENV', 'true');
    expect(await status()).toMatchObject({ choiceNeeded: true, usesEnv: true, envNeeded: [] });
    await save({ mode: 'local', networks: custom });
    expect((await status())['envNeeded']).toEqual([
      'PRUNERR_ASK_PASSWORD=outside',
      `PRUNERR_LOCAL_NETWORKS=${custom.join(',')}`,
    ]);
    vi.stubEnv('PRUNERR_ASK_PASSWORD', 'outside');
    expect((await status())['envNeeded']).toEqual([`PRUNERR_LOCAL_NETWORKS=${custom.join(',')}`]);
    vi.stubEnv('PRUNERR_LOCAL_NETWORKS', custom.join(','));
    expect((await status())['envNeeded']).toEqual([]);
  });

  it('takes the short words for the networks', async () => {
    vi.stubEnv('CONFIG_FROM_ENV', 'true');
    await save({ mode: 'local', networks: [...DEFAULT_NETWORKS, ...TAILSCALE_NETWORKS] });
    expect((await status())['envNeeded']).toContain('PRUNERR_LOCAL_NETWORKS=private,tailscale');
    vi.stubEnv('PRUNERR_LOCAL_NETWORKS', 'private,tailscale');
    expect((await status())['access']).toMatchObject({ networks: [...DEFAULT_NETWORKS, ...TAILSCALE_NETWORKS] });
  });

  it.each([
    ['PRUNERR_ASK_PASSWORD', 'yes'],
    ['PRUNERR_LOCAL_NETWORKS', '192.168.1.0/24, 0.0.0.0/0'],
  ])('refuses to start with %s=%s', async (name, value) => {
    vi.stubEnv(name, value);
    await expect(initializeAuth()).rejects.toThrow(name);
  });
});

describe('signing in', () => {
  it('sets a cookie scripts cannot read, marked Secure behind https', async () => {
    await setUpAndSignIn();
    const plain = await call('POST', '/api/auth/login', {}, { password: PASSWORD });
    expect(plain.headers['set-cookie']![0]).toMatch(/HttpOnly; SameSite=Strict/);
    expect(plain.headers['set-cookie']![0]).not.toMatch(/Secure/);
    const https = await call('POST', '/api/auth/login', { 'x-forwarded-proto': 'https' }, { password: PASSWORD });
    expect(https.headers['set-cookie']![0]).toMatch(/Secure/);
  });

  it('refuses a wrong password, then slows down guessing', async () => {
    await setUpAndSignIn();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      statuses.push((await call('POST', '/api/auth/login', {}, { password: 'nope' })).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('expires sessions, and extends ones in use', () => {
    const start = 1_000_000;
    const token = createSession(start);
    expect(checkSession(token, start + 1000)).toEqual({ valid: true, renewed: false });
    const later = start + SESSION_TTL_MS - 1000;
    expect(checkSession(token, later)).toEqual({ valid: true, renewed: true });
    expect(checkSession(token, later + SESSION_TTL_MS - 1000).valid).toBe(true);
    expect(checkSession(token, later + 3 * SESSION_TTL_MS).valid).toBe(false);
  });
});

describe('changing the password', () => {
  it('needs the current one, and signs out other browsers', async () => {
    const cookie = await setUpAndSignIn();
    const other = cookieFrom(await call('POST', '/api/auth/login', {}, { password: PASSWORD }));
    const wrong = await call('PUT', '/api/auth/password', { cookie }, { currentPassword: 'nope', newPassword: 'new password' });
    expect(wrong.status).toBe(403);

    const res = await call('PUT', '/api/auth/password', { cookie }, { currentPassword: PASSWORD, newPassword: 'new password' });
    expect(res.status).toBe(200);
    expect((await call('GET', '/api/thing', { cookie: other })).status).toBe(401);
    expect((await call('GET', '/api/thing', { cookie: cookieFrom(res) })).status).toBe(200);
    expect((await call('POST', '/api/auth/login', {}, { password: PASSWORD })).status).toBe(401);
  });

  it('is done by PRUNERR_PASSWORD when that is set', async () => {
    const cookie = await setUpAndSignIn();
    vi.stubEnv('PRUNERR_PASSWORD', 'from the container');
    await initializeAuth();
    expect((await call('GET', '/api/thing', { cookie })).status).toBe(401);
    const signedIn = await call('POST', '/api/auth/login', {}, { password: 'from the container' });
    expect(signedIn.status).toBe(200);
    // A restart with the same value keeps people signed in.
    await initializeAuth();
    expect((await call('GET', '/api/thing', { cookie: cookieFrom(signedIn) })).status).toBe(200);
    const change = await call('PUT', '/api/auth/password', { cookie: cookieFrom(signedIn) }, {});
    expect(change.body.code).toBe('PASSWORD_FROM_ENV');
  });
});
