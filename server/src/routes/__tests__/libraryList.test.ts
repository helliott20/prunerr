import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import express from 'express';
import type { Server } from 'http';

// GET /api/library marks shows that in-progress protection keeps rules away
// from, and carries a queued item's deletion settings so the Library can
// offer "Delete now" without a trip to the Queue.

const { tmpDbPath } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return {
    tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-library-list-test-${process.pid}-${Date.now()}.db`),
  };
});

vi.mock('../../config', () => ({
  default: { dbPath: tmpDbPath, nodeEnv: 'test' },
}));

vi.mock('../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { initializeDatabase, closeDatabase, getDatabase } from '../../db/index';
import { createMediaItem } from '../../db/repositories/mediaItems';
import settingsRepo from '../../db/repositories/settings';
import libraryRouter from '../library';

let server: Server;
let baseUrl: string;

interface ListItem {
  title: string;
  status: string;
  inProgressProtected: boolean;
  deletionAction?: string;
  resetOverseerr?: boolean;
}

async function list(): Promise<Record<string, ListItem>> {
  const res = await fetch(`${baseUrl}/?limit=50`);
  const json = (await res.json()) as { success: boolean; data: { items: ListItem[] } };
  expect(json.success).toBe(true);
  return Object.fromEntries(json.data.items.map((i) => [i.title, i]));
}

describe('GET /api/library', () => {
  beforeAll(async () => {
    initializeDatabase();
    const db = getDatabase();
    const recent = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const longAgo = new Date(Date.now() - 400 * 86_400_000).toISOString();

    const watching = createMediaItem({ type: 'show', title: 'Watching', plex_id: 'rk-1' } as never);
    db.prepare('UPDATE media_items SET episode_count = 10, watched_episode_count = 4, last_watched_at = ? WHERE id = ?')
      .run(recent, watching.id);

    const stalled = createMediaItem({ type: 'show', title: 'Stalled', plex_id: 'rk-2' } as never);
    db.prepare('UPDATE media_items SET episode_count = 10, watched_episode_count = 4, last_watched_at = ? WHERE id = ?')
      .run(longAgo, stalled.id);

    const queued = createMediaItem({ type: 'movie', title: 'Queued', plex_id: 'rk-3' } as never);
    db.prepare(
      `UPDATE media_items SET status = 'pending_deletion', marked_at = ?, delete_after = ?,
         deletion_action = 'delete_files_only', reset_overseerr = 1 WHERE id = ?`
    ).run(recent, recent, queued.id);

    createMediaItem({ type: 'movie', title: 'Plain', plex_id: 'rk-4' } as never);

    const app = express();
    app.use(express.json());
    app.use(libraryRouter);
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

  it('flags shows someone is part-way through, but not stalled ones', async () => {
    const items = await list();
    expect(items['Watching']!.inProgressProtected).toBe(true);
    expect(items['Stalled']!.inProgressProtected).toBe(false);
    expect(items['Plain']!.inProgressProtected).toBe(false);
  });

  it('stops flagging them when in-progress protection is turned off', async () => {
    settingsRepo.set({ key: 'inProgress_protect', value: 'false' });
    try {
      const items = await list();
      expect(items['Watching']!.inProgressProtected).toBe(false);
    } finally {
      settingsRepo.set({ key: 'inProgress_protect', value: 'true' });
    }
  });

  it('includes deletion settings for queued items only', async () => {
    const items = await list();
    expect(items['Queued']).toMatchObject({
      status: 'queued',
      deletionAction: 'delete_files_only',
      resetOverseerr: true,
    });
    expect(items['Plain']!.deletionAction).toBeUndefined();
    expect(items['Plain']!.resetOverseerr).toBeUndefined();
  });
});
