import { describe, it, expect } from 'vitest';
import {
  buildWatchEntries,
  episodeDetailLines,
  timelineCategory,
  timelineMatchesSearch,
  type TimelineEntry,
} from '../episodeActivity';
import type { ItemPlay } from '@/types';

const at = (day: number, hour: number) => new Date(2026, 10, day, hour).toISOString();
const play = (over: Partial<ItemPlay>): ItemPlay => ({
  user: 'alice',
  stoppedAt: at(10, 20),
  watched: true,
  title: 'Pilot',
  seasonNumber: 1,
  episodeNumber: 1,
  ...over,
});
const opts = { isShow: true, partialLabel: 'not finished' };

describe('buildWatchEntries', () => {
  it('groups a show into one row per person per day', () => {
    const rows = buildWatchEntries(
      [
        play({ stoppedAt: at(11, 22), episodeNumber: 3, title: 'Three', watched: false }),
        play({ stoppedAt: at(11, 21), episodeNumber: 2, title: 'Two' }),
        play({ stoppedAt: at(11, 20), user: 'bob' }),
        play({ stoppedAt: at(10, 20) }),
      ],
      opts
    );
    expect(rows.map((r) => [r.actorName, r.action, r.metadata?.['count']])).toEqual([
      ['alice', 'episodes_watched', 2],
      ['bob', 'episodes_watched', 1],
      ['alice', 'episodes_watched', 1],
    ]);
    expect(rows[0]!.createdAt).toBe(at(11, 22));
    // Oldest first inside the row, with the unfinished one marked.
    expect(episodeDetailLines(rows[0]!, String)).toEqual([
      { code: 'S01E02', title: 'Two' },
      { code: 'S01E03', title: 'Three', meta: 'not finished' },
    ]);
  });

  it('counts a rewatch once and says started when nothing finished', () => {
    const rows = buildWatchEntries(
      [play({ watched: false, stoppedAt: at(10, 21) }), play({ watched: false, stoppedAt: at(10, 20) })],
      opts
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'episodes_started', metadata: { count: 1 } });
  });

  it('keys episodes without numbers by title', () => {
    const rows = buildWatchEntries(
      [play({ seasonNumber: null, episodeNumber: null, title: 'Adrift' })],
      opts
    );
    expect(episodeDetailLines(rows[0]!, String)).toEqual([{ code: '', title: 'Adrift' }]);
  });

  it('gives a movie a row per day with its play count', () => {
    const rows = buildWatchEntries(
      [play({ stoppedAt: at(10, 22) }), play({ stoppedAt: at(10, 18) })],
      { isShow: false, partialLabel: '' }
    );
    expect(rows).toEqual([
      expect.objectContaining({ eventType: 'watch', action: 'movie_watched', metadata: { plays: 2 } }),
    ]);
  });
});

const entry = (over: Partial<TimelineEntry>): TimelineEntry => ({
  id: 1,
  eventType: 'manual_action',
  action: 'item_queued',
  actorType: 'user',
  actorId: null,
  actorName: null,
  targetType: null,
  targetId: null,
  targetTitle: null,
  metadata: null,
  createdAt: at(1, 1),
  ...over,
});

describe('timelineCategory', () => {
  it('sorts rows into filter groups', () => {
    expect(timelineCategory(entry({ eventType: 'watch', action: 'episodes_watched' }))).toBe('watches');
    expect(timelineCategory(entry({}))).toBe('queue');
    expect(timelineCategory(entry({ eventType: 'deletion', action: 'item_deleted' }))).toBe('queue');
    expect(timelineCategory(entry({ eventType: 'rule_match', action: 'rule_matched' }))).toBe('rules');
    expect(timelineCategory(entry({ eventType: 'protection', action: 'protected' }))).toBe('protection');
    expect(timelineCategory(entry({ action: 'collection_protected' }))).toBe('protection');
    expect(timelineCategory(entry({ eventType: 'sonarr_history', action: 'episodes_imported' }))).toBe('downloads');
    expect(timelineCategory(entry({ eventType: 'scan', action: 'scanned' }))).toBe('scans');
  });
});

describe('timelineMatchesSearch', () => {
  const e = entry({ actorName: 'Sam', metadata: { episodes: [{ code: 'S02E05', title: 'Adrift' }] } });
  it('matches the label, the person and the episodes, ignoring case', () => {
    expect(timelineMatchesSearch(e, 'Queued for deletion', 'queued')).toBe(true);
    expect(timelineMatchesSearch(e, 'x', 'sam')).toBe(true);
    expect(timelineMatchesSearch(e, 'x', 's02e05')).toBe(true);
    expect(timelineMatchesSearch(e, 'x', 'adr')).toBe(true);
    expect(timelineMatchesSearch(e, 'x', 'harry')).toBe(false);
    expect(timelineMatchesSearch(e, 'x', '  ')).toBe(true);
  });
});
