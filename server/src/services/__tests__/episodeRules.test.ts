import { describe, it, expect, vi } from 'vitest';

vi.mock('../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { episodeActionFor, episodeQualifies, selectEpisodeTargets } from '../episodeRules';
import { episodeKey } from '../episodeWatches';
import type { EpisodeRuleOptions } from '../../types';

const now = new Date('2026-12-01T12:00:00Z');
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const viewer = (user: string, d: number, watched = true) => ({ user, lastWatched: daysAgo(d), watched, plays: 1 });
const anyone30: EpisodeRuleOptions = { watchedBy: 'anyone', users: [], daysSinceWatched: 30, wholeSeasons: false };

describe('episodeQualifies', () => {
  it('needs a finished play and nobody playing it within the wait', () => {
    expect(episodeQualifies([viewer('alice', 40)], anyone30, now)).toBe(true);
    expect(episodeQualifies([viewer('alice', 20)], anyone30, now)).toBe(false);
    expect(episodeQualifies([viewer('alice', 40, false)], anyone30, now)).toBe(false);
    expect(episodeQualifies(undefined, anyone30, now)).toBe(false);
  });

  it('lets any recent play, even an unfinished rewatch, hold it back', () => {
    expect(episodeQualifies([viewer('alice', 40), viewer('bob', 2, false)], anyone30, now)).toBe(false);
  });

  it('with named people, waits for every one of them (ignoring case)', () => {
    const both: EpisodeRuleOptions = { ...anyone30, watchedBy: 'all', users: ['Alice', 'bob'] };
    expect(episodeQualifies([viewer('alice', 40)], both, now)).toBe(false);
    expect(episodeQualifies([viewer('alice', 40), viewer('bob', 35, false)], both, now)).toBe(false);
    expect(episodeQualifies([viewer('alice', 40), viewer('bob', 35)], both, now)).toBe(true);
    expect(episodeQualifies([viewer('alice', 40)], { ...both, users: [] }, now)).toBe(false);
  });

  it('with no wait, queues as soon as it is finished', () => {
    expect(episodeQualifies([viewer('alice', 0)], { ...anyone30, daysSinceWatched: 0 }, now)).toBe(true);
  });
});

describe('episodeActionFor', () => {
  it('keeps episode actions and turns full removal into deleting the files', () => {
    expect(episodeActionFor('delete_files_only')).toBe('delete_files_only');
    expect(episodeActionFor('full_removal')).toBe('unmonitor_and_delete');
  });
});

describe('selectEpisodeTargets', () => {
  const ep = (id: number, season: number, number: number, hasFile = true) => ({
    id, seriesId: 1, seasonNumber: season, episodeNumber: number, title: `E${id}`, monitored: true, hasFile,
    episodeFileId: hasFile ? id + 100 : 0,
  });
  const episodes = [ep(1, 1, 1), ep(2, 1, 2), ep(3, 2, 1), ep(4, 2, 2), ep(5, 2, 3, false)] as never[];
  const files = [101, 102, 103, 104].map((id) => ({ id, seriesId: 1, seasonNumber: 1, size: 1000 })) as never[];
  const viewers = new Map([
    [episodeKey(1, 1), [viewer('alice', 40)]],
    [episodeKey(1, 2), [viewer('alice', 39)]],
    [episodeKey(2, 1), [viewer('alice', 38)]],
    [episodeKey(2, 2), [viewer('alice', 5)]],
    // Already deleted: watched long ago, but no file left to remove.
    [episodeKey(2, 3), [viewer('alice', 60)]],
  ]);
  const ids = (targets: Array<{ episode: { id: number } }>) => targets.map((t) => t.episode.id);

  it('picks each episode that qualifies', () => {
    expect(ids(selectEpisodeTargets({ episodes, files, viewers, options: anyone30, action: 'unmonitor_and_delete', now }))).toEqual([1, 2, 3]);
  });

  it('never re-queues an episode whose file is already gone', () => {
    expect(ids(selectEpisodeTargets({ episodes, files, viewers, options: anyone30, action: 'delete_files_only', now }))).not.toContain(5);
  });

  it('skips episodes taken back out of the queue', () => {
    expect(ids(selectEpisodeTargets({ episodes, files, viewers, options: anyone30, action: 'unmonitor_and_delete', excluded: new Set([2]), now }))).toEqual([1, 3]);
  });

  it('with whole seasons, only takes seasons where every episode with a file qualifies', () => {
    const options = { ...anyone30, wholeSeasons: true };
    expect(ids(selectEpisodeTargets({ episodes, files, viewers, options, action: 'unmonitor_and_delete', now }))).toEqual([1, 2]);
  });
});
