/**
 * Episode rules: queue a show's watched episodes rather than the whole show.
 *
 * An episode rule is an ordinary rule with `episode_options` set. Its
 * conditions pick the shows it looks at (an empty condition list means every
 * show in its scope), and the options pick the episodes: ones that have been
 * watched (by anyone, or by every one of a list of people) and that nobody
 * has played for a number of days. Matching episodes go into the same
 * episode queue as hand-picked ones, with the rule's grace period.
 *
 * Unlike whole-show rules, in-progress protection does not hold these back:
 * clearing out what someone has already watched while they carry on is the
 * point. Protected and excluded shows are still left alone, and so is any
 * episode someone took back out of the queue after a rule put it there.
 */
import mediaItemsRepo from '../db/repositories/mediaItems';
import episodeDeletionsRepo from '../db/repositories/episodeDeletions';
import { evaluateRuleConditions, type EvaluationContext } from '../rules/engine';
import { buildEvaluationContext } from '../rules/context';
import { ruleScopeMatches } from '../rules/scope';
export { isEpisodeRule } from '../rules/scope';
import { loadExclusionPatterns, matchesExclusionPattern } from '../scheduler/tasks';
import { getArrClientsForItem, linkItemToArr } from './init';
import { showPlays } from './viewers';
import { episodeKey, viewersByEpisode, type EpisodeViewer } from './episodeWatches';
import {
  isEpisodeDeletionAction,
  queueEpisodeDeletions,
  resolveTargets,
  type EpisodeDeletionAction,
  type EpisodeTarget,
} from './episodeDeletions';
import type { SonarrEpisode, SonarrEpisodeFile } from './types';
import type { EpisodeRuleOptions, MediaItem, Rule } from '../types';
import type { QueuedMatch } from '../scheduler/tasks';
import type { WatchHistoryCacheEntry } from '../db/repositories/watchHistoryCache';
import logger from '../utils/logger';

const DAY_MS = 86_400_000;

/** Episode rules can't remove a series from Sonarr; that falls back to deleting the files. */
export function episodeActionFor(deletionAction: string): EpisodeDeletionAction {
  return isEpisodeDeletionAction(deletionAction) ? deletionAction : 'unmonitor_and_delete';
}

/**
 * Whether an episode's viewers meet the rule: someone (or everyone named)
 * finished it, and nobody has played it for `daysSinceWatched` days. Any play
 * counts towards the wait, finished or not, so a rewatch holds it back.
 */
export function episodeQualifies(
  viewers: ReadonlyArray<EpisodeViewer> | undefined,
  options: EpisodeRuleOptions,
  now: Date = new Date()
): boolean {
  if (!viewers || viewers.length === 0) return false;
  const latest = Math.max(...viewers.map((v) => new Date(v.lastWatched).getTime()));
  if (now.getTime() - latest < options.daysSinceWatched * DAY_MS) return false;

  if (options.watchedBy === 'anyone') return viewers.some((v) => v.watched);
  const finished = new Set(viewers.filter((v) => v.watched).map((v) => v.user.toLowerCase()));
  return options.users.length > 0 && options.users.every((user) => finished.has(user.toLowerCase()));
}

export interface SelectEpisodesInput {
  episodes: SonarrEpisode[];
  files: SonarrEpisodeFile[];
  viewers: Map<string, EpisodeViewer[]>;
  options: EpisodeRuleOptions;
  action: EpisodeDeletionAction;
  /** Episodes taken back out of the queue after a rule queued them. */
  excluded?: ReadonlySet<number>;
  now?: Date;
}

/**
 * The episodes a rule would queue for one show. With `wholeSeasons`, a season
 * only counts once every episode in it that has a file qualifies.
 */
export function selectEpisodeTargets({
  episodes,
  files,
  viewers,
  options,
  action,
  excluded = new Set(),
  now = new Date(),
}: SelectEpisodesInput): EpisodeTarget[] {
  const qualifies = (episode: SonarrEpisode) =>
    !excluded.has(episode.id) &&
    episodeQualifies(viewers.get(episodeKey(episode.seasonNumber, episode.episodeNumber)), options, now);

  let episodeIds: number[];
  if (options.wholeSeasons) {
    const bySeason = new Map<number, SonarrEpisode[]>();
    for (const episode of episodes) {
      if (!episode.hasFile) continue;
      const season = bySeason.get(episode.seasonNumber) ?? [];
      season.push(episode);
      bySeason.set(episode.seasonNumber, season);
    }
    episodeIds = [...bySeason.values()]
      .filter((season) => season.every(qualifies))
      .flatMap((season) => season.map((e) => e.id));
  } else {
    // An episode with no file is already gone (or never arrived): nothing to queue.
    episodeIds = episodes.filter((e) => e.hasFile && qualifies(e)).map((e) => e.id);
  }

  return resolveTargets({ episodes, files, episodeIds, action });
}

/** A show's plays include a finished one old enough to matter: worth asking Sonarr about. */
function mightHaveEpisodes(plays: WatchHistoryCacheEntry[], options: EpisodeRuleOptions, now: Date): boolean {
  const cutoff = now.getTime() - options.daysSinceWatched * DAY_MS;
  return plays.some((p) => p.watched && new Date(p.stopped_at).getTime() <= cutoff);
}

export interface EpisodeRuleShowResult {
  item: MediaItem;
  /** Episodes that meet the rule, already-queued ones included. */
  targets: Array<EpisodeTarget & { viewers: EpisodeViewer[]; alreadyQueued: boolean }>;
  /** Episodes newly added to the queue (0 on a dry run). */
  queued: number;
}

export interface EpisodeRuleRunResult {
  shows: EpisodeRuleShowResult[];
  /** Shows the rule looked at (in scope, not protected, conditions met). */
  showsChecked: number;
  /** Shows skipped because they are protected or excluded. */
  showsProtected: number;
  /** Shows that couldn't be looked up in Sonarr. */
  showsUnavailable: number;
  episodesMatched: number;
  episodesQueued: number;
  bytesMatched: number;
  /** A preview stopped early at `maxLookups`. */
  truncated?: boolean;
}

export interface RunEpisodeRuleOptions {
  /** Work out what would be queued without queueing it. */
  dryRun?: boolean;
  now?: Date;
  ctx?: EvaluationContext;
  /** Defaults to every monitored show. */
  items?: MediaItem[];
  /** Stop after this many shows have been looked up in Sonarr (previews). */
  maxLookups?: number;
}

function normaliseShowTitle(title: string | null | undefined): string {
  return (title ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Show titles held by more than one show in the library (The Office, US and
 * UK). Plays for those can't be told apart by title, so only plays matched by
 * the show's own rating key count for them.
 */
function sharedShowTitles(): Set<string> {
  const counts = new Map<string, number>();
  for (const item of mediaItemsRepo.fetchAll({ excludeDeleted: true })) {
    if (item.type !== 'show') continue;
    const title = normaliseShowTitle(item.title);
    if (title) counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n > 1).map(([title]) => title));
}

/** One ITEMS_MARKED entry per show an episode rule queued episodes of. */
export function episodeRunMatches(rule: Rule, run: EpisodeRuleRunResult, now: Date = new Date()): QueuedMatch[] {
  const deleteAfter = new Date(now.getTime() + (rule.grace_period_days ?? 7) * DAY_MS).toISOString();
  return run.shows
    .filter((show) => show.queued > 0)
    .map((show) => ({
      item: { ...show.item, title: `${show.item.title} (${show.queued} episode${show.queued === 1 ? '' : 's'})` },
      rule,
      deleteAfter,
    }));
}

/**
 * Run one episode rule over the library. On a dry run nothing is queued, and
 * the result says what would be.
 */
export async function runEpisodeRule(
  rule: Rule,
  { dryRun = false, now = new Date(), ctx, items, maxLookups }: RunEpisodeRuleOptions = {}
): Promise<EpisodeRuleRunResult> {
  const options = rule.episode_options;
  const result: EpisodeRuleRunResult = {
    shows: [],
    showsChecked: 0,
    showsProtected: 0,
    showsUnavailable: 0,
    episodesMatched: 0,
    episodesQueued: 0,
    bytesMatched: 0,
  };
  if (!options) return result;

  const action = episodeActionFor(rule.deletion_action);
  const evaluation = ctx ?? buildEvaluationContext();
  const exclusionPatterns = loadExclusionPatterns();
  const shows = (items ?? mediaItemsRepo.fetchAll({ status: 'monitored' as MediaItem['status'] })).filter(
    (item) => item.type === 'show' && ruleScopeMatches({ ...rule, media_type: 'show' }, item)
  );
  const ambiguousTitles = sharedShowTitles();
  let lookups = 0;

  for (const show of shows) {
    if (show.is_protected || (exclusionPatterns.length > 0 && matchesExclusionPattern(show, exclusionPatterns))) {
      result.showsProtected++;
      continue;
    }
    if (!evaluateRuleConditions(rule.conditions, show, evaluation)) continue;
    result.showsChecked++;

    const plays = showPlays(show, { byTitle: !ambiguousTitles.has(normaliseShowTitle(show.title)) });
    if (!mightHaveEpisodes(plays, options, now)) continue;
    if (maxLookups !== undefined && lookups >= maxLookups) {
      result.truncated = true;
      break;
    }
    lookups++;

    let item = show;
    let { sonarr, instanceId } = getArrClientsForItem(item);
    // Linking writes to the library, so a preview only uses what is already linked.
    if (!sonarr && !dryRun) {
      item = await linkItemToArr(item);
      ({ sonarr, instanceId } = getArrClientsForItem(item));
    }
    if (!sonarr || !item.sonarr_id) {
      result.showsUnavailable++;
      continue;
    }

    let episodes: SonarrEpisode[];
    let files: SonarrEpisodeFile[];
    try {
      [episodes, files] = await Promise.all([sonarr.getEpisodes(item.sonarr_id), sonarr.getEpisodeFiles(item.sonarr_id)]);
    } catch (error) {
      logger.warn(`Episode rule "${rule.name}": could not load "${item.title}" from Sonarr`, error);
      result.showsUnavailable++;
      continue;
    }

    const viewers = viewersByEpisode(plays, episodes);
    const targets = selectEpisodeTargets({
      episodes,
      files,
      viewers,
      options,
      action,
      excluded: episodeDeletionsRepo.getRuleExclusions(item.id),
      now,
    });
    if (targets.length === 0) continue;

    const pending = new Set(episodeDeletionsRepo.getPendingForItem(item.id).map((row) => row.episode_id));
    let queued = 0;
    if (!dryRun) {
      const fresh = targets.filter((t) => !pending.has(t.episode.id));
      queued = queueEpisodeDeletions({
        item,
        seriesId: item.sonarr_id,
        arrInstance: instanceId,
        targets: fresh,
        action,
        gracePeriodDays: rule.grace_period_days,
        rule: { id: rule.id, name: rule.name },
        now,
      }).length;
    }

    result.shows.push({
      item,
      targets: targets.map((target) => ({
        ...target,
        viewers: viewers.get(episodeKey(target.episode.seasonNumber, target.episode.episodeNumber)) ?? [],
        alreadyQueued: pending.has(target.episode.id),
      })),
      queued,
    });
    result.episodesMatched += targets.length;
    result.episodesQueued += queued;
    result.bytesMatched += targets.reduce((sum, t) => sum + (t.file?.size ?? 0), 0);
  }

  if (!dryRun && result.episodesQueued > 0) {
    logger.info(`Episode rule "${rule.name}" queued ${result.episodesQueued} episode(s)`);
  }
  return result;
}
