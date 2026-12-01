import { describe, it, expect } from 'vitest';
import { viewersByEpisode, episodeKey } from '../episodeWatches';

const episodes = [
  { seasonNumber: 1, episodeNumber: 1, title: 'Pilot' },
  { seasonNumber: 1, episodeNumber: 2, title: 'The Hand' },
  { seasonNumber: 2, episodeNumber: 1, title: 'Pilot' }, // same title as S1E1
  { seasonNumber: 2, episodeNumber: 2, title: 'Homecoming' },
];

function play(over: Record<string, unknown>) {
  return {
    username: 'alice',
    watched: true,
    stopped_at: '2026-11-01T20:00:00Z',
    media_title: null,
    media_type: 'episode',
    season_number: null,
    episode_number: null,
    ...over,
  } as never;
}

describe('viewersByEpisode', () => {
  it('matches by season and episode number first', () => {
    const v = viewersByEpisode([play({ season_number: 2, episode_number: 1, media_title: 'Pilot' })], episodes);
    expect(v.get(episodeKey(2, 1))?.map((x) => x.user)).toEqual(['alice']);
    expect(v.has(episodeKey(1, 1))).toBe(false);
  });

  it('falls back to a title only when it is unique in the show', () => {
    const v = viewersByEpisode(
      [play({ media_title: '  the HAND ' }), play({ media_title: 'Pilot', username: 'bob' })],
      episodes
    );
    expect(v.get(episodeKey(1, 2))?.[0]?.user).toBe('alice');
    // "Pilot" is two episodes, so bob's play can't be placed.
    expect(v.has(episodeKey(1, 1))).toBe(false);
    expect(v.has(episodeKey(2, 1))).toBe(false);
  });

  it('ignores numbers Sonarr does not list, movies and unknown users', () => {
    const v = viewersByEpisode(
      [
        play({ season_number: 9, episode_number: 9 }),
        play({ media_type: 'movie', season_number: 1, episode_number: 1 }),
        play({ username: '', season_number: 1, episode_number: 1 }),
      ],
      episodes
    );
    expect(v.size).toBe(0);
  });

  it('folds repeat plays per person and lists the latest viewer first', () => {
    const v = viewersByEpisode(
      [
        play({ season_number: 2, episode_number: 2, watched: false, stopped_at: '2026-11-01T10:00:00Z' }),
        play({ season_number: 2, episode_number: 2, watched: true, stopped_at: '2026-11-03T10:00:00Z' }),
        play({ season_number: 2, episode_number: 2, username: 'bob', watched: false, stopped_at: '2026-11-02T10:00:00Z' }),
      ],
      episodes
    );
    expect(v.get(episodeKey(2, 2))).toEqual([
      { user: 'alice', lastWatched: '2026-11-03T10:00:00.000Z', watched: true, plays: 2 },
      { user: 'bob', lastWatched: '2026-11-02T10:00:00.000Z', watched: false, plays: 1 },
    ]);
  });
});
