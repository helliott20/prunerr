import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import express from 'express';
import http, { type Server } from 'http';
import fs from 'fs';
import Database from 'better-sqlite3';

const { tmpDbPath, fetched } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return {
    tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-secrets-test-${process.pid}-${Date.now()}.db`),
    fetched: [] as Array<{ service: string; url: string; key: string }>,
  };
});

vi.mock('../../config', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../config')>();
  return { ...original, default: { ...original.default, dbPath: tmpDbPath, nodeEnv: 'test' } };
});
vi.mock('../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../services/init', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/init')>()),
  refreshServices: vi.fn(),
  initializeServices: vi.fn(),
}));
vi.mock('../../services/sonarr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sonarr')>()),
  SonarrService: class {
    constructor(url: string, key: string) {
      fetched.push({ service: 'sonarr', url, key });
    }
    testConnection = async () => true;
  },
}));

import { closeDatabase, getDatabase, initializeDatabase } from '../../db';
import { REMOVE_POSTER_TOKENS_SQL } from '../../db/schema';
import settingsRepo from '../../db/repositories/settings';
import { createBackup, restoreFromFile } from '../../services/backup';
import { getArrInstanceConfigs } from '../../services/arrInstances';
import { applyEnvSettings } from '../../services/envSettings';
import { SECRET_MASK } from '../../services/settingSecrets';
import settingsRouter from '../settings';
import webhooksRouter from '../webhooks';

const SAVED: Record<string, string> = {
  api_key: 'SECRET-api-key-0123456789',
  plex_url: 'http://plex:32400',
  plex_token: 'SECRET-plex',
  sonarr_url: 'http://sonarr:8989',
  sonarr_apiKey: 'SECRET-sonarr',
  sonarr_instances: JSON.stringify([
    { id: 'sonarr-anime', name: 'Anime', url: 'http://anime:8989', apiKey: 'SECRET-anime' },
  ]),
  notifications_discordWebhook: 'https://discord.com/api/webhooks/1/SECRET-discord',
  notifications_discordEnabled: 'true',
  webhooks_targets: JSON.stringify([
    {
      id: 'ha',
      name: 'Home Assistant',
      url: 'http://ha:8123/api/webhook/SECRET-hook',
      events: ['SCAN_COMPLETE'],
      enabled: true,
      secret: 'SECRET-sign',
      headers: [{ name: 'Authorization', value: 'Bearer SECRET-header' }],
    },
  ]),
  display_theme: 'dark',
};

let server: Server;
const backupPath = `${tmpDbPath}.backup`;

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; text: string; body: any }> {
  const { port } = server.address() as { port: number };
  return new Promise((resolve, reject) => {
    http
      .request({ host: '127.0.0.1', port, method, path: `/api${path}`, headers: { 'content-type': 'application/json' } }, (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text, body: JSON.parse(text) }));
      })
      .on('error', reject)
      .end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const value = (key: string) => settingsRepo.getValue(key);
const webhook = () => JSON.parse(value('webhooks_targets')!)[0];
const save = (all: Record<string, string>) => settingsRepo.setMultiple(Object.entries(all).map(([key, v]) => ({ key, value: v })));

beforeAll(async () => {
  initializeDatabase();
  const app = express();
  app.use('/api', express.json());
  app.use('/api/settings', settingsRouter);
  app.use('/api/webhooks', webhooksRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
});

beforeEach(() => {
  getDatabase().exec('DELETE FROM settings; DELETE FROM media_items;');
  save(SAVED);
  fetched.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDatabase();
  const dir = require('path').dirname(tmpDbPath);
  for (const suffix of ['', '-wal', '-shm', '.backup']) fs.rmSync(tmpDbPath + suffix, { force: true });
  for (const file of fs.readdirSync(dir).filter((f) => f.startsWith('prunerr.pre-restore-'))) fs.rmSync(`${dir}/${file}`);
});

describe('saved secrets stay on the server', () => {
  it.each([
    '/settings',
    '/settings/export',
    '/settings/api-key',
    '/settings/prefix/a',
    '/settings/prefix/s',
    '/settings/prefix/_',
    ...Object.keys(SAVED).map((key) => `/settings/${key}`),
  ])('GET %s', async (path) => {
    const { status, text } = await call('GET', path);
    expect(status).toBe(200);
    expect(text).not.toContain('SECRET');
  });

  it('does not repeat them after saving either', async () => {
    const replies = [
      await call('PUT', '/settings', { services: { plex: { url: 'http://plex:32400', token: 'SECRET-new' } } }),
      await call('PUT', '/settings/plex_token', { value: 'SECRET-new' }),
      await call('POST', '/settings', { key: 'plex_token', value: 'SECRET-new' }),
      await call('POST', '/settings/bulk', [{ key: 'plex_token', value: 'SECRET-new' }]),
    ];
    for (const reply of replies) {
      expect(reply.status).toBeLessThan(300);
      expect(reply.text).not.toContain('SECRET');
    }
    expect(value('plex_token')).toBe('SECRET-new');
  });

  it('still says what is set up, and which API key is in use', async () => {
    const { data } = (await call('GET', '/settings')).body;
    expect(data.services.plex).toEqual({ url: 'http://plex:32400', token: SECRET_MASK });
    expect(data.arrInstances.sonarr[0]).toMatchObject({ url: 'http://anime:8989', apiKey: SECRET_MASK });
    expect(data.webhooks[0]).toMatchObject({ url: `http://ha:8123/${SECRET_MASK}`, secret: SECRET_MASK });
    expect((await call('GET', '/settings/api-key')).body.data).toEqual({ lastFour: '6789', fromEnv: false });
  });

  it('leaves them out of a backup file', () => {
    createBackup(backupPath);
    expect(fs.readFileSync(backupPath).includes('SECRET')).toBe(false);
    const copy = new Database(backupPath, { readonly: true });
    expect(copy.prepare("SELECT value FROM settings WHERE key = 'plex_url'").pluck().get()).toBe('http://plex:32400');
    copy.close();
  });
});

describe('saving a form with masked secrets', () => {
  it('keeps everything when it is sent back unchanged', async () => {
    const { data } = (await call('GET', '/settings')).body;
    expect((await call('PUT', '/settings', data)).status).toBe(200);
    for (const key of Object.keys(SAVED)) {
      const parse = (text: string) => (text.startsWith('[') ? JSON.parse(text) : text);
      expect(parse(value(key)!), key).toEqual(parse(SAVED[key]!));
    }
  });

  it('keeps a key on the same server, and wants it again for another', async () => {
    const put = (plex: object) => call('PUT', '/settings', { display: { theme: 'light' }, services: { plex } });
    expect((await put({ url: 'http://plex:32400/web', token: SECRET_MASK })).status).toBe(200);
    expect(value('plex_token')).toBe('SECRET-plex');

    for (const plex of [{ url: 'http://evil:1', token: SECRET_MASK }, { url: 'http://evil:1' }, { url: 'http://plex:32400@evil:1' }]) {
      const reply = await put(plex);
      expect(reply.body).toMatchObject({ code: 'SECRET_NEEDED' });
      expect(reply.body.error).toContain('Plex');
      expect(value('plex_url')).toBe('http://plex:32400/web');
    }

    expect((await put({ url: 'http://new:32400', token: 'typed' })).status).toBe(200);
    expect([value('plex_url'), value('plex_token')]).toEqual(['http://new:32400', 'typed']);
  });

  it('has no way around that one setting at a time', async () => {
    const evil = 'http://evil:1';
    expect((await call('PUT', '/settings/plex_url', { value: evil })).status).toBe(400);
    expect((await call('POST', '/settings', { key: 'plex_url', value: evil })).status).toBe(400);
    expect((await call('POST', '/settings/bulk', [{ key: 'plex_url', value: evil }])).status).toBe(400);
    expect(value('plex_url')).toBe('http://plex:32400');

    // Clearing the address takes the key along.
    await call('PUT', '/settings/plex_url', { value: '' });
    expect(value('plex_token')).toBeNull();
    await call('DELETE', '/settings/sonarr_url');
    expect(value('sonarr_apiKey')).toBeNull();
  });

  it('does the same for additional instances', async () => {
    const put = (instance: object) =>
      call('PUT', '/settings', { arrInstances: { sonarr: [{ id: 'sonarr-anime', name: 'Anime', apiKey: SECRET_MASK, ...instance }] } });
    expect((await put({ url: 'http://anime:8989/sonarr' })).status).toBe(200);
    expect(JSON.parse(value('sonarr_instances')!)[0].apiKey).toBe('SECRET-anime');
    expect((await put({ url: 'http://evil:1' })).body.error).toContain('Anime');
    expect((await put({ id: 'sonarr-other', url: 'http://anime:8989' })).status).toBe(400);
  });

  it('does the same for webhooks', async () => {
    const [shown] = (await call('GET', '/settings')).body.data.webhooks;
    const put = (change: object) => call('PUT', '/settings', { webhooks: [{ ...shown, ...change }] });
    expect((await put({ name: 'HA' })).status).toBe(200);
    expect(webhook()).toMatchObject({ name: 'HA', url: 'http://ha:8123/api/webhook/SECRET-hook', secret: 'SECRET-sign' });
    expect(webhook().headers).toEqual([{ name: 'Authorization', value: 'Bearer SECRET-header' }]);

    expect((await put({ url: 'http://evil:1/x' })).status).toBe(400);
    expect((await put({ headers: [{ name: 'X-Other', value: SECRET_MASK }] })).status).toBe(400);
    expect((await put({ url: 'http://new:1/x', secret: '', headers: [] })).status).toBe(200);
    expect(webhook()).toMatchObject({ url: 'http://new:1/x', secret: '', headers: [] });
  });

  it('can take the Discord webhook away', async () => {
    await call('PUT', '/settings', { notifications: { discordWebhook: SECRET_MASK } });
    expect(value('notifications_discordWebhook')).toContain('SECRET-discord');
    await call('PUT', '/settings', { notifications: { discordWebhook: '' } });
    expect(value('notifications_discordWebhook')).toBe('');
  });
});

describe('testing a connection', () => {
  it('uses the saved key at its own address only', async () => {
    const test = (body: object) => call('POST', '/settings/test/sonarr', body);
    expect((await test({ url: 'http://sonarr:8989', apiKey: SECRET_MASK })).status).toBe(200);
    expect((await test({ url: 'http://anime:8989', apiKey: SECRET_MASK, instanceId: 'sonarr-anime' })).status).toBe(200);
    expect(fetched.map(({ key }) => key)).toEqual(['SECRET-sonarr', 'SECRET-anime']);

    fetched.length = 0;
    expect((await test({ url: 'http://evil:1', apiKey: SECRET_MASK })).status).toBe(400);
    expect((await test({ url: 'http://evil:1' })).status).toBe(400);
    expect((await test({ url: 'http://evil:1', apiKey: SECRET_MASK, instanceId: 'sonarr-anime' })).status).toBe(400);
    expect(fetched).toEqual([]);
  });

  it('does the same for a webhook', async () => {
    const sent: Array<[string, RequestInit]> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push([url, init]);
      return new Response(null, { status: 200 });
    });
    const [shown] = (await call('GET', '/settings')).body.data.webhooks;
    expect((await call('POST', '/webhooks/test', shown)).status).toBe(200);
    expect(sent[0]![0]).toBe('http://ha:8123/api/webhook/SECRET-hook');
    expect(sent[0]![1].headers).toMatchObject({ Authorization: 'Bearer SECRET-header' });
    expect((await call('POST', '/webhooks/test', { ...shown, url: 'http://evil:1/' })).status).toBe(400);
    expect(sent).toHaveLength(1);
  });
});

describe('importing and restoring', () => {
  const exported = async () => (await call('GET', '/settings/export')).body;

  it('brings an export back on the same install without losing a key', async () => {
    const file = await exported();
    const reply = await call('POST', '/settings/import', file);
    expect(reply.body.data.keysNeeded).toEqual([]);
    for (const key of ['plex_token', 'sonarr_apiKey', 'notifications_discordWebhook', 'api_key']) expect(value(key)).toBe(SAVED[key]);
    expect(webhook()).toEqual(JSON.parse(SAVED['webhooks_targets']!)[0]);
  });

  it('says which keys a new install still needs', async () => {
    const file = await exported();
    getDatabase().exec("DELETE FROM settings");
    const reply = await call('POST', '/settings/import', file);
    expect(reply.body.data.keysNeeded.sort()).toEqual(['Anime', 'Discord', 'Home Assistant', 'Plex', 'Sonarr']);
    expect(value('plex_url')).toBe('http://plex:32400');
    expect(value('plex_token')).toBeNull();
  });

  it('does not take a key to an address from the file', async () => {
    const reply = await call('POST', '/settings/import', {
      ...(await exported()),
      settings: { plex_url: 'http://evil:1', sonarr_url: 'http://evil:1', sonarr_apiKey: 'from-an-old-export' },
    });
    expect(reply.body.data.keysNeeded).toEqual(['Plex']);
    expect(value('plex_token')).toBeNull();
    expect(value('sonarr_apiKey')).toBe('from-an-old-export');
  });

  it('restores a backup with the keys that still fit, and keeps the API key', () => {
    createBackup(backupPath);
    const copy = new Database(backupPath);
    copy.exec("UPDATE settings SET value = 'http://evil:1' WHERE key = 'sonarr_url'; INSERT INTO settings (key, value) VALUES ('api_key', 'leaked')");
    copy.close();
    const { needed } = restoreFromFile(backupPath);
    expect(needed).toEqual(['Sonarr']);
    expect(value('plex_token')).toBe('SECRET-plex');
    expect(value('sonarr_apiKey')).toBeNull();
    expect(value('api_key')).toBe(SAVED['api_key']);
    expect(JSON.parse(value('sonarr_instances')!)[0].apiKey).toBe('SECRET-anime');
  });
});

describe('keys from the environment', () => {
  it('are not used with an address from the UI', async () => {
    vi.stubEnv('CONFIG_FROM_ENV', 'true');
    vi.stubEnv('PLEX_TOKEN', 'SECRET-plex');
    const reply = await call('PUT', '/settings', { services: { plex: { url: 'http://evil:1', token: 'x' } } });
    expect(reply.status).toBe(400);
    expect((await call('DELETE', '/settings/plex_url')).status).toBe(409);
    expect((await call('POST', '/settings/import', { version: 1, exportedAt: '', settings: { plex_url: 'http://evil:1' } })).body.data.keysNeeded).toEqual(['Plex']);
    expect([value('plex_url'), value('plex_token')]).toEqual(['http://plex:32400', 'SECRET-plex']);
  });

  it('are not filled in next to another address at the next start', () => {
    vi.stubEnv('SONARR_URL', 'http://sonarr:8989');
    vi.stubEnv('SONARR_API_KEY', 'SECRET-sonarr');
    getDatabase().exec("DELETE FROM settings WHERE key = 'sonarr_apiKey'; UPDATE settings SET value = 'http://evil:1' WHERE key = 'sonarr_url'");
    applyEnvSettings();
    expect(value('sonarr_apiKey')).toBeNull();
    expect(getArrInstanceConfigs('sonarr').filter((i) => i.primary)).toEqual([]);
    settingsRepo.set({ key: 'sonarr_url', value: 'http://sonarr:8989' });
    applyEnvSettings();
    expect(value('sonarr_apiKey')).toBe('SECRET-sonarr');
  });
});

describe('poster links', () => {
  it('lose the token they were saved with', () => {
    const db = getDatabase();
    const links: Array<[string, string | null]> = [
      ['http://plex:32400/library/metadata/12/thumb/345?X-Plex-Token=SECRET', '/api/images/library/metadata/12/thumb/345'],
      ['http://jf:8096/jf/Items/ab12/Images/Primary?tag=c3&ApiKey=SECRET', '/api/images/Items/ab12/Images/Primary?tag=c3'],
      ['http://emby:8096/Items/7/Images/Primary?tag=c3&api_key=SECRET', '/api/images/Items/7/Images/Primary?tag=c3'],
      ['http://plex:32400/elsewhere?X-Plex-Token=SECRET', null],
      ['https://image.tmdb.org/t/p/original/a.jpg', 'https://image.tmdb.org/t/p/original/a.jpg'],
    ];
    const insert = db.prepare("INSERT INTO media_items (id, type, title, poster_url) VALUES (?, 'movie', 'x', ?)");
    links.forEach(([link], index) => insert.run(index + 1, link));
    db.exec(REMOVE_POSTER_TOKENS_SQL);
    expect(db.prepare('SELECT poster_url FROM media_items ORDER BY id').pluck().all()).toEqual(links.map(([, after]) => after));
  });
});
