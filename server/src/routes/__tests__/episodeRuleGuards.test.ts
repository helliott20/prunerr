import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import express from 'express';
import type { Server } from 'http';

// Episode rules can't use Disk pressure, and one whose stored options can't be
// read is held off rather than run as a whole-show rule.

const { tmpDbPath } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return { tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-ep-guards-${process.pid}-${Date.now()}.db`) };
});

vi.mock('../../config', () => ({ default: { dbPath: tmpDbPath, nodeEnv: 'test' } }));
vi.mock('../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../scheduler/tasks', () => ({
  queueItemForDeletion: vi.fn(),
  notifyItemsQueued: vi.fn(),
  loadExclusionPatterns: () => [],
  matchesExclusionPattern: () => false,
}));

import { initializeDatabase, getDatabase, closeDatabase } from '../../db/index';
import rulesRepo from '../../db/repositories/rules';
import rulesRouter from '../rules';

let server: Server;
let baseUrl: string;

const episodeOptions = { watchedBy: 'anyone', users: [], daysSinceWatched: 30, wholeSeasons: false };
const diskPressure = {
  version: 2,
  root: { kind: 'group', logic: 'AND', children: [{ kind: 'condition', field: 'disk_pressure', operator: 'equals', value: 'low' }] },
};
const empty = { version: 2, root: { kind: 'group', logic: 'AND', children: [] } };

async function send(method: string, path: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as { success: boolean; error?: string; data?: { id: number } } };
}

describe('episode rule guards', () => {
  beforeAll(async () => {
    initializeDatabase();
    const app = express();
    app.use(express.json());
    app.use(rulesRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
        resolve();
      });
    });
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDatabase();
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(tmpDbPath + suffix); } catch { /* ignore */ }
    }
  });

  const base = { name: 'Episodes', type: 'custom', action: 'delete', mediaType: 'tv' };

  it('refuses to create an episode rule that uses Disk pressure', async () => {
    const res = await send('POST', '/', { ...base, conditions: diskPressure, episodeOptions });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Disk pressure/);
    expect((await send('POST', '/', { ...base, conditions: diskPressure })).status).toBe(201);
  });

  it('refuses an update that would combine the two, from either side', async () => {
    const episodeRule = await send('POST', '/', { ...base, conditions: empty, episodeOptions });
    expect(episodeRule.status).toBe(201);
    expect((await send('PUT', `/${episodeRule.body.data!.id}`, { conditions: diskPressure })).status).toBe(400);

    const pressureRule = await send('POST', '/', { ...base, conditions: diskPressure });
    expect((await send('PUT', `/${pressureRule.body.data!.id}`, { episodeOptions })).status).toBe(400);
    expect((await send('PUT', `/${pressureRule.body.data!.id}`, { name: 'Renamed' })).status).toBe(200);
  });

  it('holds off a rule whose stored episode options are unreadable', async () => {
    const created = await send('POST', '/', { ...base, conditions: empty, episodeOptions });
    const id = created.body.data!.id;
    getDatabase().prepare('UPDATE rules SET episode_options = ? WHERE id = ?').run('{"watchedBy":"nobody"}', id);

    const rule = rulesRepo.rules.getById(id)!;
    expect(rule.enabled).toBe(false);
    expect(rule.episode_options_invalid).toBe(true);
    expect(rulesRepo.rules.getEnabled().map((r) => r.id)).not.toContain(id);

    const run = await send('POST', `/${id}/run`);
    expect(run.status).toBe(400);
    expect(run.body.error).toMatch(/save it again/);

    // Saving it again with good options brings it back.
    await send('PUT', `/${id}`, { episodeOptions, enabled: true });
    expect(rulesRepo.rules.getById(id)!.enabled).toBe(true);
  });
});
