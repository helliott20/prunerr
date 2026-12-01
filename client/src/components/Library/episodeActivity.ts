import type { ActivityLogEntry, ItemPlay, SonarrHistoryEvent, SonarrHistoryEventType } from '@/types';

/**
 * A timeline row. Real activity entries and the synthetic ones we derive from
 * Sonarr history render through the same path, so the event type is widened to
 * a plain string here.
 */
export type TimelineEntry = Omit<ActivityLogEntry, 'eventType'> & { eventType: string };

/** One episode line inside a grouped row. */
export interface EpisodeDetailLine {
  code: string;
  title: string;
  meta?: string;
}

/** Sonarr history events that happened within this window group into one row. */
const GROUP_WINDOW_MS = 6 * 60 * 60 * 1000;

const ACTION_BY_EVENT: Record<SonarrHistoryEventType, string> = {
  grabbed: 'episodes_grabbed',
  imported: 'episodes_imported',
  upgraded: 'episodes_upgraded',
  deleted: 'episodes_removed_in_sonarr',
  failed: 'episodes_failed',
};

function episodeCode(seasonNumber: number, episodeNumber: number): string {
  return `S${String(seasonNumber).padStart(2, '0')}E${String(episodeNumber).padStart(2, '0')}`;
}

/**
 * Group Sonarr history into timeline rows.
 *
 * A season that imports over an afternoon becomes one row of "8 episodes
 * imported" rather than eight near-identical lines; the episodes themselves
 * stay in the metadata so the row can be expanded.
 *
 * Events must be newest first (the API returns them that way).
 */
export function buildEpisodeHistoryEntries(
  events: SonarrHistoryEvent[],
  windowMs: number = GROUP_WINDOW_MS
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  let current: { eventType: SonarrHistoryEventType; events: SonarrHistoryEvent[] } | null = null;

  const flush = () => {
    if (!current) return;
    const [newest] = current.events;
    if (!newest) return;

    entries.push({
      // Synthetic rows never collide with real activity ids, which are positive.
      id: -1_000_000 - entries.length,
      eventType: 'sonarr_history',
      action: ACTION_BY_EVENT[current.eventType],
      actorType: 'scheduler',
      actorId: null,
      actorName: 'Sonarr',
      targetType: null,
      targetId: null,
      targetTitle: null,
      metadata: {
        count: current.events.length,
        episodes: current.events.map((event) => ({
          code: episodeCode(event.seasonNumber, event.episodeNumber),
          title: event.episodeTitle,
          quality: event.quality,
        })),
      },
      createdAt: newest.date,
    });
    current = null;
  };

  for (const event of events) {
    if (
      current &&
      current.eventType === event.eventType &&
      Math.abs(
        new Date(current.events[current.events.length - 1]!.date).getTime() -
          new Date(event.date).getTime()
      ) <= windowMs
    ) {
      current.events.push(event);
      continue;
    }

    flush();
    current = { eventType: event.eventType, events: [event] };
  }
  flush();

  return entries;
}

/**
 * Pull the per-episode lines out of an entry's metadata, for both our own
 * grouped entries (queued/deleted) and the synthetic Sonarr ones.
 */
export function episodeDetailLines(
  entry: TimelineEntry,
  formatSize: (bytes: number) => string
): EpisodeDetailLine[] {
  const episodes = entry.metadata?.['episodes'];
  if (!Array.isArray(episodes)) return [];

  return episodes.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const episode = raw as { code?: unknown; title?: unknown; size?: unknown; quality?: unknown; meta?: unknown };
    if (typeof episode.code !== 'string') return [];

    const meta =
      typeof episode.meta === 'string'
        ? episode.meta
        : typeof episode.quality === 'string'
        ? episode.quality
        : typeof episode.size === 'number' && episode.size > 0
          ? formatSize(episode.size)
          : undefined;

    return [
      {
        code: episode.code,
        title: typeof episode.title === 'string' ? episode.title : '',
        ...(meta ? { meta } : {}),
      },
    ];
  });
}

/** How many episodes an entry covers, for the count shown on the row. */
export function episodeCount(entry: TimelineEntry): number {
  const count = entry.metadata?.['count'];
  if (typeof count === 'number') return count;
  const episodes = entry.metadata?.['episodes'];
  return Array.isArray(episodes) ? episodes.length : 0;
}

/** Local calendar day of a timestamp, for grouping plays. */
function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/**
 * Turn media server plays into timeline rows: one row per person per day.
 *
 * For a show the row says how many episodes they played that day and expands
 * to the episodes, with the ones they stopped part-way through marked by
 * `partialLabel`. A movie gets a row per day it was played. Plays must be
 * newest first (the API returns them that way).
 */
export function buildWatchEntries(
  plays: ItemPlay[],
  { isShow, partialLabel }: { isShow: boolean; partialLabel: string }
): TimelineEntry[] {
  const groups = new Map<string, ItemPlay[]>();
  for (const play of plays) {
    const key = `${play.user}|${localDay(play.stoppedAt)}`;
    const group = groups.get(key);
    if (group) group.push(play);
    else groups.set(key, [play]);
  }

  let n = 0;
  return [...groups.values()].map((group) => {
    const newest = group[0]!;
    const anyFinished = group.some((p) => p.watched);

    // One line per episode, oldest first, keeping whether any play finished.
    const episodes = new Map<string, { code: string; title: string; finished: boolean }>();
    if (isShow) {
      for (const play of [...group].reverse()) {
        const code =
          play.seasonNumber != null && play.episodeNumber != null
            ? episodeCode(play.seasonNumber, play.episodeNumber)
            : '';
        const key = code || (play.title ?? '').toLowerCase();
        const existing = episodes.get(key);
        if (existing) existing.finished ||= play.watched;
        else episodes.set(key, { code, title: play.title ?? '', finished: play.watched });
      }
    }

    return {
      id: -2_000_000 - n++,
      eventType: 'watch',
      action: isShow
        ? anyFinished ? 'episodes_watched' : 'episodes_started'
        : anyFinished ? 'movie_watched' : 'movie_started',
      actorType: 'user',
      actorId: null,
      actorName: newest.user,
      targetType: null,
      targetId: null,
      targetTitle: null,
      metadata: isShow
        ? {
            count: episodes.size,
            episodes: [...episodes.values()].map((e) => ({
              code: e.code,
              title: e.title,
              ...(e.finished ? {} : { meta: partialLabel }),
            })),
          }
        : { plays: group.length },
      createdAt: newest.stoppedAt,
    } satisfies TimelineEntry;
  });
}

/** Groups the timeline's category filter offers. */
export type TimelineCategory = 'watches' | 'queue' | 'rules' | 'protection' | 'downloads' | 'scans' | 'other';

const QUEUE_ACTIONS = new Set([
  'item_queued',
  'item_deleted',
  'item_restored',
  'episodes_queued',
  'episodes_unqueued',
  'episodes_deleted',
  'episodes_unmonitored',
]);

/** Which filter group a timeline row belongs to. */
export function timelineCategory(entry: TimelineEntry): TimelineCategory {
  if (entry.eventType === 'watch') return 'watches';
  if (entry.eventType === 'sonarr_history') return 'downloads';
  if (entry.eventType === 'deletion' || QUEUE_ACTIONS.has(entry.action)) return 'queue';
  if (entry.eventType === 'rule_match' || entry.action === 'in_progress_kept') return 'rules';
  if (entry.eventType === 'protection' || entry.action.includes('protected')) return 'protection';
  if (entry.eventType === 'scan') return 'scans';
  return 'other';
}

/**
 * Whether a row matches a search: its label, who did it, what it was about,
 * and the episodes behind it all count.
 */
export function timelineMatchesSearch(entry: TimelineEntry, label: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [label, entry.actorName, entry.targetTitle];
  const episodes = entry.metadata?.['episodes'];
  if (Array.isArray(episodes)) {
    for (const raw of episodes) {
      if (raw && typeof raw === 'object') {
        const e = raw as { code?: unknown; title?: unknown };
        if (typeof e.code === 'string') haystack.push(e.code);
        if (typeof e.title === 'string') haystack.push(e.title);
      }
    }
  }
  return haystack.some((value) => typeof value === 'string' && value.toLowerCase().includes(q));
}
