import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';

// Cached plays keep the season and episode number, and a play cached before
// numbers were recorded picks them up the next time it is synced.

const { tmpDbPath } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return { tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-whc-numbers-${process.pid}-${Date.now()}.db`) };
});

vi.mock('../../../config', () => ({ default: { dbPath: tmpDbPath, nodeEnv: 'test' } }));
vi.mock('../../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { initializeDatabase, closeDatabase } from '../../index';
import watchHistoryCache from '../watchHistoryCache';

const base = {
  plex_rating_key: 'rk-ep',
  username: 'alice',
  watched: true,
  stopped_at: '2026-11-01T20:00:00Z',
  media_title: 'Pilot',
  media_type: 'episode',
  show_title: 'Lost',
};

describe('watchHistoryCache season and episode numbers', () => {
  beforeAll(() => initializeDatabase());
  afterAll(() => {
    closeDatabase();
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(tmpDbPath + suffix); } catch { /* ignore */ }
    }
  });

  it('stores them', () => {
    watchHistoryCache.insertBatch([{ ...base, session_id: 's1', season_number: 1, episode_number: 1 }]);
    const [row] = watchHistoryCache.getByShowTitle('Lost');
    expect(row).toMatchObject({ season_number: 1, episode_number: 1, watched: true });
  });

  it('fills them in on an older play when it is synced again', () => {
    watchHistoryCache.insertBatch([{ ...base, session_id: 's2', stopped_at: '2026-11-02T20:00:00Z' }]);
    expect(watchHistoryCache.getByShowTitle('Lost').find((r) => r.session_id === 's2')?.season_number).toBeNull();

    watchHistoryCache.insertBatch([{ ...base, session_id: 's2', stopped_at: '2026-11-02T20:00:00Z', season_number: 2, episode_number: 5 }]);
    const row = watchHistoryCache.getByShowTitle('Lost').find((r) => r.session_id === 's2');
    expect(row).toMatchObject({ season_number: 2, episode_number: 5 });
    expect(watchHistoryCache.getCount()).toBe(2);
  });
});
