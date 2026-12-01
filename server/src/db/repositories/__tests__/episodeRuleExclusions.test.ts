import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';

// Taking a rule-queued episode back out of the queue keeps episode rules off
// it; taking out one queued by hand doesn't.

const { tmpDbPath } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return { tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-ep-excl-${process.pid}-${Date.now()}.db`) };
});

vi.mock('../../../config', () => ({ default: { dbPath: tmpDbPath, nodeEnv: 'test' } }));
vi.mock('../../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { initializeDatabase, closeDatabase } from '../../index';
import { createMediaItem } from '../mediaItems';
import episodeDeletions from '../episodeDeletions';

describe('episode rule exclusions', () => {
  let showId: number;
  beforeAll(() => {
    initializeDatabase();
    showId = createMediaItem({ type: 'show', title: 'Lost', plex_id: 'rk' } as never).id;
  });
  afterAll(() => {
    closeDatabase();
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(tmpDbPath + suffix); } catch { /* ignore */ }
    }
  });

  const row = (episodeId: number, ruleId: number | null) => ({
    media_item_id: showId, series_id: 1, season_number: 1, episode_number: episodeId, episode_id: episodeId,
    series_title: 'Lost', episode_title: `E${episodeId}`, deletion_action: 'unmonitor_and_delete',
    delete_after: '2027-01-01T00:00:00Z', rule_id: ruleId,
  });

  it('records rule-queued episodes cancelled by id or by episode id', () => {
    const [a, b] = episodeDeletions.createMany([row(1, 7), row(2, null), row(3, 7)]);
    expect(a!.rule_id).toBe(7);
    expect(b!.rule_id).toBeNull();
    episodeDeletions.cancelByIds([a!.id, b!.id]);
    episodeDeletions.cancelByEpisodeIds(showId, [3]);
    expect([...episodeDeletions.getRuleExclusions(showId)].sort()).toEqual([1, 3]);
    expect(episodeDeletions.getPendingForItem(showId)).toHaveLength(0);
  });
});
