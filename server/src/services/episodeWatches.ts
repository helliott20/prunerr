import type { WatchHistoryCacheEntry } from '../db/repositories/watchHistoryCache';

/**
 * Who watched which episode of a show, from the cached watch history.
 *
 * A cached play is matched to an episode by season and episode number when
 * the provider reported them, and otherwise by episode title — but only when
 * that title belongs to a single episode of the show, so two episodes called
 * "Pilot" are never confused. Plays that match nothing are left out.
 */

/** The parts of an episode the matcher needs (a Sonarr episode fits). */
export interface EpisodeRef {
  seasonNumber: number;
  episodeNumber: number;
  title?: string | null;
}

/** One person's watching of one episode. */
export interface EpisodeViewer {
  user: string;
  /** Latest play of this episode by this person (ISO). */
  lastWatched: string;
  /** True once any of their plays of it finished. */
  watched: boolean;
  plays: number;
}

export function episodeKey(seasonNumber: number, episodeNumber: number): string {
  return `${seasonNumber}:${episodeNumber}`;
}

function normaliseTitle(title: string | null | undefined): string | null {
  const t = title?.trim().toLowerCase().replace(/\s+/g, ' ');
  return t ? t : null;
}

type Play = Pick<
  WatchHistoryCacheEntry,
  'username' | 'watched' | 'stopped_at' | 'media_title' | 'media_type' | 'season_number' | 'episode_number'
>;

/** The episode key a play belongs to, or null when it can't be told. */
export function makeEpisodeResolver(episodes: ReadonlyArray<EpisodeRef>): (play: Play) => string | null {
  const keys = new Set<string>();
  const byTitle = new Map<string, string | null>();
  for (const ep of episodes) {
    const key = episodeKey(ep.seasonNumber, ep.episodeNumber);
    keys.add(key);
    const title = normaliseTitle(ep.title);
    if (!title) continue;
    // A title shared by two episodes is ambiguous: remember it as unusable.
    byTitle.set(title, byTitle.has(title) ? null : key);
  }

  return (play) => {
    if (play.media_type === 'movie') return null;
    if (play.season_number != null && play.episode_number != null) {
      const key = episodeKey(play.season_number, play.episode_number);
      return keys.has(key) ? key : null;
    }
    const title = normaliseTitle(play.media_title);
    return title ? (byTitle.get(title) ?? null) : null;
  };
}

/**
 * Viewers of each episode, keyed by `episodeKey`, each list most recent
 * first. Episodes nobody played are absent.
 */
export function viewersByEpisode(
  plays: ReadonlyArray<Play>,
  episodes: ReadonlyArray<EpisodeRef>
): Map<string, EpisodeViewer[]> {
  const resolve = makeEpisodeResolver(episodes);
  const perEpisode = new Map<string, Map<string, EpisodeViewer>>();

  for (const play of plays) {
    const key = resolve(play);
    if (!key || !play.username) continue;
    const at = new Date(play.stopped_at);
    if (Number.isNaN(at.getTime())) continue;
    const iso = at.toISOString();

    const viewers = perEpisode.get(key) ?? new Map<string, EpisodeViewer>();
    const existing = viewers.get(play.username);
    if (existing) {
      existing.plays++;
      existing.watched ||= play.watched;
      if (iso > existing.lastWatched) existing.lastWatched = iso;
    } else {
      viewers.set(play.username, { user: play.username, lastWatched: iso, watched: play.watched, plays: 1 });
    }
    perEpisode.set(key, viewers);
  }

  const out = new Map<string, EpisodeViewer[]>();
  for (const [key, viewers] of perEpisode) {
    out.set(
      key,
      [...viewers.values()].sort((a, b) => b.lastWatched.localeCompare(a.lastWatched) || a.user.localeCompare(b.user))
    );
  }
  return out;
}
