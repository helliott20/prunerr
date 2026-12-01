import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';

// runEpisodeRule against a real database and a fake Sonarr: plays matched by
// show title must not leak between two shows that share a title.

const { tmpDbPath } = vi.hoisted(() => {
  const osMod = require('os');
  const pathMod = require('path');
  return { tmpDbPath: pathMod.join(osMod.tmpdir(), `prunerr-ep-run-${process.pid}-${Date.now()}.db`) };
});

vi.mock('../../config', () => ({ default: { dbPath: tmpDbPath, nodeEnv: 'test' } }));
vi.mock('../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../scheduler/tasks', () => ({
  loadExclusionPatterns: () => [],
  matchesExclusionPattern: () => false,
}));

const episodes = [1, 2].map((n) => ({
  id: n, seriesId: 0, seasonNumber: 1, episodeNumber: n, title: `Episode ${n}`, monitored: true, hasFile: true,
  episodeFileId: 100 + n,
}));
const files = [101, 102].map((id) => ({ id, seriesId: 0, seasonNumber: 1, size: 1000 }));
const fakeSonarr = { getEpisodes: vi.fn(async () => episodes), getEpisodeFiles: vi.fn(async () => files) };
const linkItemToArr = vi.fn(async (item: unknown) => item);
vi.mock('../init', () => ({
  getArrClientsForItem: () => ({ sonarr: fakeSonarr, radarr: null, instanceId: 'sonarr-1' }),
  linkItemToArr: (item: unknown) => linkItemToArr(item),
}));

import { initializeDatabase, closeDatabase } from '../../db/index';
import { createMediaItem } from '../../db/repositories/mediaItems';
import watchHistoryCache from '../../db/repositories/watchHistoryCache';
import { episodeRunMatches, runEpisodeRule } from '../episodeRules';
import type { Rule } from '../../types';

const now = new Date('2026-12-01T12:00:00Z');
const rule: Rule = {
  id: 7, name: 'Watched episodes', profile_id: null, type: 'custom', media_type: 'show', library_keys: null,
  conditions: JSON.stringify({ version: 2, root: { kind: 'group', logic: 'AND', children: [] } }),
  action: 'delete', enabled: true, grace_period_days: 3, deletion_action: 'unmonitor_and_delete',
  reset_overseerr: false, priority: 0,
  episode_options: { watchedBy: 'anyone', users: [], daysSinceWatched: 30, wholeSeasons: false },
  created_at: '', updated_at: '',
};

describe('runEpisodeRule', () => {
  beforeAll(() => {
    initializeDatabase();
    createMediaItem({ type: 'show', title: 'The Office', plex_id: 'rk-us', sonarr_id: 1, status: 'monitored' } as never);
    createMediaItem({ type: 'show', title: 'The Office', plex_id: 'rk-uk', sonarr_id: 2, status: 'monitored' } as never);
    createMediaItem({ type: 'show', title: 'Lost', plex_id: 'rk-lost', sonarr_id: 3, status: 'monitored' } as never);
    const play = (key: string | null, show: string) => ({
      plex_rating_key: key ?? `ep-${show}`, username: 'alice', watched: true,
      stopped_at: '2026-10-01T12:00:00Z', session_id: `${key}-${show}`, media_title: 'Episode 1',
      media_type: 'episode', show_title: show, season_number: 1, episode_number: 1,
    });
    // UK plays carry the show's rating key; Lost's plays only match by title.
    watchHistoryCache.insertBatch([play('rk-uk', 'The Office'), play(null, 'Lost')]);
  });
  afterAll(() => {
    closeDatabase();
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(tmpDbPath + suffix); } catch { /* ignore */ }
    }
  });

  it('keeps title-matched plays off a show whose title another show shares', async () => {
    const run = await runEpisodeRule(rule, { dryRun: true, now });
    const matched = run.shows.map((s) => `${s.item.title}:${s.item.plex_id}`).sort();
    expect(matched).toEqual(['Lost:rk-lost', 'The Office:rk-uk']);
    expect(linkItemToArr).not.toHaveBeenCalled();
  });

  it('stops a preview after the lookup cap', async () => {
    const run = await runEpisodeRule(rule, { dryRun: true, now, maxLookups: 1 });
    expect(run.shows).toHaveLength(1);
    expect(run.truncated).toBe(true);
  });

  it('queues for real and reports one notification entry per show', async () => {
    const run = await runEpisodeRule(rule, { now });
    expect(run.episodesQueued).toBe(2);
    const matches = episodeRunMatches(rule, run, now);
    expect(matches.map((m) => m.item.title).sort()).toEqual(['Lost (1 episode)', 'The Office (1 episode)']);
    expect(matches[0]!.deleteAfter).toBe('2026-12-04T12:00:00.000Z');
    // A second run finds them already queued and adds nothing.
    const again = await runEpisodeRule(rule, { now });
    expect(again.episodesQueued).toBe(0);
    expect(episodeRunMatches(rule, again, now)).toEqual([]);
  });
});
