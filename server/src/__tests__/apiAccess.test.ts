import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import http, { type Server } from 'http';
import fs from 'fs';
import path from 'path';

const { tmpDbPath } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return { tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-access-test-${process.pid}-${Date.now()}.db`) };
});

vi.mock('../config', async (importOriginal) => {
  const original = await importOriginal<typeof import('../config')>();
  return { ...original, default: { ...original.default, dbPath: tmpDbPath, nodeEnv: 'test' } };
});
vi.mock('../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  morganStream: { write: () => {} },
}));

import app from '../app';
import { initializeDatabase, closeDatabase, getDatabase } from '../db';
import { DEFAULT_NETWORKS, saveAccessRule } from '../services/localAccess';

/** Every route on disk, so a new one is covered without touching this test. */
function allRoutes(): Array<[method: string, path: string]> {
  const dir = path.join(__dirname, '../routes');
  const index = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  const files = new Map([...index.matchAll(/import (\w+) from '\.\/(\w+)'/g)].map((m) => [m[1]!, m[2]!]));
  const mounts = [...index.matchAll(/router\.use\('([^']+)', (\w+)\)/g)].map((m) => [m[1]!, files.get(m[2]!)!]);
  return [...mounts, ['/auth', 'auth']].flatMap(([mount, file]) => {
    const source = fs.readFileSync(path.join(dir, `${file}.ts`), 'utf8');
    return [...source.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)].map(
      (m): [string, string] => [m[1]!.toUpperCase(), `/api${mount}${m[2] === '/' ? '' : m[2]!.replace(/:\w+/g, '1')}`]
    );
  });
}

const PUBLIC = new Set([
  'GET /api/health',
  'GET /api/health/ping',
  'GET /api/health/live',
  'GET /api/health/ready',
  'GET /api/health/version',
  'GET /api/auth/status',
  'POST /api/auth/setup',
  'POST /api/auth/login',
  'POST /api/auth/logout',
]);
const PRIVATE = allRoutes().filter(([method, url]) => !PUBLIC.has(`${method} ${url}`));

let server: Server;

function status(method: string, url: string, headers: Record<string, string>): Promise<number> {
  const { port } = server.address() as { port: number };
  return new Promise((resolve, reject) => {
    http
      .request({ host: '127.0.0.1', port, method, path: url, headers }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
      .on('error', reject)
      .end();
  });
}

beforeAll(async () => {
  initializeDatabase();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
});

beforeEach(() => getDatabase().exec('DELETE FROM auth_access'));

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDatabase();
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(tmpDbPath + suffix, { force: true });
});

describe('every API route', () => {
  it('is found by this test', () => {
    expect(PRIVATE.length).toBeGreaterThan(80);
    expect(PRIVATE).toContainEqual(['GET', '/api/settings']);
    expect(PRIVATE).toContainEqual(['PUT', '/api/auth/access']);
  });

  it.each([
    ['from outside, before anyone has chosen', false, { 'x-forwarded-for': '203.0.113.9' }],
    ['by a public name, before anyone has chosen', false, { host: 'prunerr.example.com' }],
    ['with the wrong API key', false, { 'x-api-key': 'wrong' }],
    ['with a made-up session', true, { cookie: 'prunerr_session=0123' }],
    ['from the local network, when everyone needs the password', true, {}],
  ])('refuses a request %s', async (_name, everyone, headers) => {
    if (everyone) saveAccessRule({ mode: 'always', networks: DEFAULT_NETWORKS });
    const open: string[] = [];
    for (const [method, url] of PRIVATE) {
      const code = await status(method, url, headers as Record<string, string>);
      if (code !== 401) open.push(`${method} ${url} answered ${code}`);
    }
    expect(open).toEqual([]);
  });

  it('refuses the local network until somebody has chosen, except to choose', async () => {
    for (const [method, url] of PRIVATE) {
      const expected = `${method} ${url}` === 'PUT /api/auth/access' ? 400 : 401;
      expect(await status(method, url, {}), `${method} ${url}`).toBe(expected);
    }
  });

  it('refuses changes from another website', async () => {
    for (const [method, url] of PRIVATE.filter(([m]) => m !== 'GET')) {
      expect(await status(method, url, { origin: 'http://evil.example' }), `${method} ${url}`).toBe(403);
    }
  });
});
