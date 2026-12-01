import { memo, useState } from 'react';
import {
  PlayCircle,
  Trash2,
  Zap,
  Shield,
  User,
  AlertCircle,
  ChevronRight,
  Clock,
  Download,
  Plus,
  Search,
  Eye,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { cn, formatBytes, formatRelativeTime, formatDate } from '@/lib/utils';
import { Badge } from '@/components/common/Badge';
import { useMediaServerName } from '@/hooks/useApi';
import {
  buildEpisodeHistoryEntries,
  buildWatchEntries,
  episodeCount,
  episodeDetailLines,
  timelineCategory,
  timelineMatchesSearch,
  type TimelineCategory,
  type TimelineEntry,
} from './episodeActivity';
import type { ActivityLogEntry, ItemPlay, SonarrHistoryEvent } from '@/types';

// Event type visual configuration (icons/colours only; labels are localised in-component)
const EVENT_CONFIG: Record<
  string,
  { icon: typeof PlayCircle; colorClass: string; bgClass: string }
> = {
  scan: {
    icon: PlayCircle,
    colorClass: 'text-accent-text',
    bgClass: 'bg-accent-500/15 border-accent-500/20',
  },
  deletion: {
    icon: Trash2,
    colorClass: 'text-ruby-text',
    bgClass: 'bg-ruby-500/15 border-ruby-500/20',
  },
  rule_match: {
    icon: Zap,
    colorClass: 'text-violet-text',
    bgClass: 'bg-violet-500/15 border-violet-500/20',
  },
  protection: {
    icon: Shield,
    colorClass: 'text-emerald-text',
    bgClass: 'bg-emerald-500/15 border-emerald-500/20',
  },
  manual_action: {
    icon: User,
    colorClass: 'text-accent-text',
    bgClass: 'bg-amber-500/15 border-amber-500/20',
  },
  // Derived from Sonarr's own history rather than Prunerr's activity log.
  sonarr_history: {
    icon: Download,
    colorClass: 'text-cyan-text',
    bgClass: 'bg-cyan-500/15 border-cyan-500/20',
  },
  // Plays from the media server's watch history.
  watch: {
    icon: Eye,
    colorClass: 'text-emerald-text',
    bgClass: 'bg-emerald-500/15 border-emerald-500/20',
  },
  error: {
    icon: AlertCircle,
    colorClass: 'text-ruby-text',
    bgClass: 'bg-ruby-500/15 border-ruby-500/20',
  },
};

// Stable logic keys for synthetic lifecycle entries; the action string doubles as
// the icon-lookup key while the visible text is localised separately.
const SYNTHETIC_FIRST_SCANNED = 'First scanned by Prunerr';
const SYNTHETIC_ADDED_TO_PLEX = 'Added to Plex';

const ACTOR_CONFIG: Record<string, { variant: 'accent' | 'violet' | 'warning' }> = {
  scheduler: { variant: 'accent' },
  user: { variant: 'violet' },
  rule: { variant: 'warning' },
};

// Timeline actor/action phrasing lives in the shared `common` namespace, so
// these module helpers resolve via the i18n singleton (called during render,
// so they track the active language) rather than a library-bound t.
function actorLabel(actorType: string): string {
  switch (actorType) {
    case 'scheduler': return i18n.t('timeline.actor.scheduler', 'Scheduler');
    case 'user': return i18n.t('timeline.actor.user', 'User');
    case 'rule': return i18n.t('timeline.actor.rule', 'Rule');
    default: return actorType;
  }
}

/** Human-readable labels for raw action strings. */
function formatAction(entry: TimelineEntry): string {
  const actionLabels: Record<string, string> = {
    protected: i18n.t('timeline.action.protected', 'Item protected'),
    unprotected: i18n.t('timeline.action.unprotected', 'Item unprotected'),
    collection_protected: i18n.t('timeline.action.collectionProtected', 'Collection protected'),
    collection_unprotected: i18n.t('timeline.action.collectionUnprotected', 'Collection unprotected'),
    item_queued: i18n.t('timeline.action.itemQueued', 'Queued for deletion'),
    item_deleted: i18n.t('timeline.action.itemDeleted', 'Deleted'),
    item_restored: i18n.t('timeline.action.itemRestored', 'Restored'),
    rule_matched: i18n.t('timeline.action.ruleMatched', 'Matched by rule'),
    in_progress_kept: i18n.t('timeline.action.inProgressKept', 'Kept in library: someone is watching it'),
    scanned: i18n.t('timeline.action.scanned', 'Library scan'),
    [SYNTHETIC_FIRST_SCANNED]: i18n.t('timeline.action.firstScanned', 'First scanned by Prunerr'),
    [SYNTHETIC_ADDED_TO_PLEX]: i18n.t('timeline.action.addedToPlex', 'Added to {{name}}', {
      name: String(entry.metadata?.['mediaServer'] ?? 'Plex'),
    }),
  };

  // Episode-level rows carry their own count, so their labels are pluralised.
  const count = episodeCount(entry);
  const episodeLabels: Record<string, string> = {
    episodes_imported: i18n.t('timeline.action.episodesImported', '{{count}} episodes downloaded', { count }),
    episodes_grabbed: i18n.t('timeline.action.episodesGrabbed', '{{count}} episodes sent to the downloader', { count }),
    episodes_upgraded: i18n.t('timeline.action.episodesUpgraded', '{{count}} episodes upgraded', { count }),
    episodes_removed_in_sonarr: i18n.t('timeline.action.episodesRemovedInSonarr', '{{count}} episode files removed in Sonarr', { count }),
    episodes_failed: i18n.t('timeline.action.episodesFailed', '{{count}} episode downloads failed', { count }),
    episodes_queued: i18n.t('timeline.action.episodesQueued', '{{count}} episodes queued for deletion', { count }),
    episodes_unqueued: i18n.t('timeline.action.episodesUnqueued', '{{count}} episodes taken out of the queue', { count }),
    episodes_deleted: i18n.t('timeline.action.episodesDeleted', '{{count}} episodes deleted', { count }),
    episodes_unmonitored: i18n.t('timeline.action.episodesUnmonitored', '{{count}} episodes unmonitored', { count }),
    episodes_watched: i18n.t('timeline.action.episodesWatched', 'Watched {{count}} episodes', { count }),
    episodes_started: i18n.t('timeline.action.episodesStarted', 'Started {{count}} episodes', { count }),
  };
  if (entry.action === 'movie_watched') return i18n.t('timeline.action.movieWatched', 'Watched');
  if (entry.action === 'movie_started') return i18n.t('timeline.action.movieStarted', 'Started watching');
  // A single episode played reads better named than counted.
  if (entry.eventType === 'watch' && count === 1) {
    const [only] = episodeDetailLines(entry, formatBytes);
    if (only) {
      const episode = [only.code, only.title].filter(Boolean).join(' · ');
      return entry.action === 'episodes_started'
        ? i18n.t('timeline.action.episodeStarted', 'Started {{episode}}', { episode })
        : i18n.t('timeline.action.episodeWatched', 'Watched {{episode}}', { episode });
    }
  }
  if (episodeLabels[entry.action]) return episodeLabels[entry.action]!;
  const label = actionLabels[entry.action];
  if (label) {
    // Append collection/target name from metadata or targetTitle for context
    if (entry.action.startsWith('collection_') && entry.targetTitle) {
      return `${label}: ${entry.targetTitle}`;
    }
    return label;
  }
  // Fallback: replace underscores and capitalise
  return entry.action.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

interface ActivityTimelineProps {
  entries: ActivityLogEntry[];
  isLoading?: boolean;
  addedAt?: string;
  firstScannedAt?: string;
  /** Sonarr history for a show, folded in as grouped download/import rows. */
  sonarrHistory?: SonarrHistoryEvent[];
  /** Media server plays, folded in as one row per person per day. */
  plays?: ItemPlay[];
  isShow?: boolean;
}

/** Filter chips in display order. */
const CATEGORY_ORDER: TimelineCategory[] = ['watches', 'queue', 'rules', 'protection', 'downloads', 'scans', 'other'];

function ActivityTimelineImpl({
  entries,
  isLoading,
  addedAt,
  firstScannedAt,
  sonarrHistory,
  plays,
  isShow = false,
}: ActivityTimelineProps) {
  const { t } = useTranslation('library');
  const mediaServer = useMediaServerName();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<TimelineCategory | 'all'>('all');
  if (isLoading) {
    return (
      <div className="space-y-4">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="flex gap-4 animate-pulse">
            <div className="w-10 h-10 rounded-xl bg-surface-800/80 flex-shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-4 bg-surface-800/80 rounded w-3/4" />
              <div className="h-3 bg-surface-800/50 rounded w-1/2" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Build synthetic entries for item lifecycle events
  const syntheticEntries: ActivityLogEntry[] = [];

  if (firstScannedAt) {
    syntheticEntries.push({
      id: -2,
      eventType: 'scan',
      action: SYNTHETIC_FIRST_SCANNED,
      actorType: 'scheduler',
      actorId: null,
      actorName: null,
      targetType: null,
      targetId: null,
      targetTitle: null,
      metadata: null,
      createdAt: firstScannedAt,
    });
  }

  if (addedAt) {
    syntheticEntries.push({
      id: -1,
      eventType: 'scan' as const,
      action: SYNTHETIC_ADDED_TO_PLEX,
      actorType: 'scheduler' as const,
      actorId: null,
      actorName: null,
      targetType: null,
      targetId: null,
      targetTitle: null,
      metadata: { mediaServer },
      createdAt: addedAt,
    });
  }

  const allEntries: TimelineEntry[] = [
    ...entries,
    ...syntheticEntries,
    ...buildEpisodeHistoryEntries(sonarrHistory ?? []),
    ...buildWatchEntries(plays ?? [], {
      isShow,
      partialLabel: t('timeline.notFinished', 'not finished'),
    }),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const hasEntries = allEntries.length > 0;

  const categoryCounts = new Map<TimelineCategory, number>();
  for (const entry of allEntries) {
    const c = timelineCategory(entry);
    categoryCounts.set(c, (categoryCounts.get(c) ?? 0) + 1);
  }
  const visibleEntries = allEntries.filter(
    (entry) =>
      (category === 'all' || timelineCategory(entry) === category) &&
      timelineMatchesSearch(entry, formatAction(entry), search)
  );
  const filtering = category !== 'all' || search.trim() !== '';
  const categoryLabels: Record<TimelineCategory, string> = {
    watches: t('timeline.filters.watches', 'Watching'),
    queue: t('timeline.filters.queue', 'Queue & deletions'),
    rules: t('timeline.filters.rules', 'Rules'),
    protection: t('timeline.filters.protection', 'Protection'),
    downloads: t('timeline.filters.downloads', 'Downloads'),
    scans: t('timeline.filters.scans', 'Scans'),
    other: t('timeline.filters.other', 'Other'),
  };

  // Icon overrides for synthetic entries
  const SYNTHETIC_ICONS: Record<string, typeof Plus> = {
    [SYNTHETIC_ADDED_TO_PLEX]: Plus,
    [SYNTHETIC_FIRST_SCANNED]: Search,
  };

  if (!hasEntries) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <div className="p-4 rounded-2xl bg-surface-800/50 mb-4">
          <Clock className="w-8 h-8 text-surface-500" />
        </div>
        <p className="text-surface-400 text-sm font-medium">{t('timeline.emptyTitle', 'No activity recorded for this item yet')}</p>
        <p className="text-surface-500 text-xs mt-1">{t('timeline.emptyDesc', 'Actions like queuing, protecting, and rule matches will appear here.')}</p>
      </div>
    );
  }

  return (
    <div>
      {/* Filters */}
      <div className="mb-5 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-500 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('timeline.filters.search', 'Search activity, people or episodes')}
            aria-label={t('timeline.filters.search', 'Search activity, people or episodes')}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-800/60 border border-surface-700/50 text-sm text-surface-200 placeholder:text-surface-500 focus:outline-none focus:border-accent-500/50"
          />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('timeline.filters.label', 'Filter activity')}>
          <CategoryChip
            active={category === 'all'}
            onClick={() => setCategory('all')}
            label={t('timeline.filters.all', 'All')}
            count={allEntries.length}
          />
          {CATEGORY_ORDER.filter((c) => (categoryCounts.get(c) ?? 0) > 0).map((c) => (
            <CategoryChip
              key={c}
              active={category === c}
              onClick={() => setCategory(c)}
              label={categoryLabels[c]}
              count={categoryCounts.get(c) ?? 0}
            />
          ))}
        </div>
      </div>

      {visibleEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <p className="text-surface-400 text-sm font-medium">
            {t('timeline.noMatches', 'No activity matches these filters')}
          </p>
          {filtering && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategory('all');
              }}
              className="mt-3 inline-flex items-center gap-1 text-xs text-accent-text hover:underline"
            >
              <X className="w-3 h-3" />
              {t('timeline.clearFilters', 'Clear filters')}
            </button>
          )}
        </div>
      ) : (
        <div className="relative">
          {/* Vertical timeline line */}
          <div className="absolute left-5 top-5 bottom-5 w-px bg-surface-700/50" />

          <div className="space-y-1">
            {visibleEntries.map((entry, index) => {
              const config = EVENT_CONFIG[entry.eventType] || {
                icon: AlertCircle,
                colorClass: 'text-surface-400',
                bgClass: 'bg-surface-800/50 border-surface-700/30',
              };
              const actorConfig = ACTOR_CONFIG[entry.actorType] || {
                variant: 'default' as const,
              };
              const EventIcon = SYNTHETIC_ICONS[entry.action] || config.icon;
              const isFirst = index === 0;
              const isLast = index === visibleEntries.length - 1;

              return (
                <TimelineRow
                  key={entry.id}
                  entry={entry}
                  icon={EventIcon}
                  colorClass={config.colorClass}
                  bgClass={config.bgClass}
                  actorVariant={actorConfig.variant}
                  isFirst={isFirst}
                  isLast={isLast}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function CategoryChip({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
        active
          ? 'bg-accent-500/20 text-accent-text border-accent-500/30'
          : 'bg-surface-800/60 text-surface-400 border-transparent hover:text-surface-200'
      )}
    >
      {label}
      <span className="tabular-nums opacity-70">{count}</span>
    </button>
  );
}

/**
 * One timeline row. Rows that cover several episodes (a queued season, a batch
 * of imports) show a count and expand to the episodes behind it, so the
 * timeline stays one line per action without losing the detail.
 */
function TimelineRow({
  entry,
  icon: EventIcon,
  colorClass,
  bgClass,
  actorVariant,
  isFirst,
  isLast,
}: {
  entry: TimelineEntry;
  icon: typeof PlayCircle;
  colorClass: string;
  bgClass: string;
  actorVariant: 'accent' | 'violet' | 'warning' | 'default';
  isFirst: boolean;
  isLast: boolean;
}) {
  const { t } = useTranslation('library');
  const [open, setOpen] = useState(false);

  const allDetails = episodeDetailLines(entry, formatBytes);
  // A single watched episode is already named in the row title.
  const details = entry.eventType === 'watch' && allDetails.length === 1 ? [] : allDetails;
  const singleMeta = entry.eventType === 'watch' && allDetails.length === 1 ? allDetails[0]!.meta : undefined;
  const freedBytes = entry.metadata?.['freedBytes'];
  // Rows derived from Sonarr's history are attributed to Sonarr, not to
  // Prunerr's scheduler.
  const fromSonarr = entry.eventType === 'sonarr_history';
  const isWatch = entry.eventType === 'watch';
  const moviePlays = entry.metadata?.['plays'];

  return (
    <div className={cn('relative flex gap-4 pl-0 py-3 group', isFirst && 'pt-0', isLast && 'pb-0')}>
      {/* Icon node */}
      <div
        className={cn(
          'relative z-10 flex-shrink-0 w-10 h-10 rounded-xl border flex items-center justify-center transition-all',
          bgClass
        )}
      >
        <EventIcon className={cn('w-4 h-4', colorClass)} />
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0 pt-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-medium text-surface-200 leading-snug">{formatAction(entry)}</p>
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              {isWatch ? (
                <Badge variant="emerald" size="sm">
                  {entry.actorName}
                </Badge>
              ) : (
                <Badge variant={fromSonarr ? 'cyan' : actorVariant} size="sm">
                  {fromSonarr ? 'Sonarr' : actorLabel(entry.actorType)}
                </Badge>
              )}
              {!fromSonarr && !isWatch && entry.actorName && (
                <span className="text-xs text-surface-500">{entry.actorName}</span>
              )}
              {singleMeta && <span className="text-xs text-surface-500">{singleMeta}</span>}
              {isWatch && typeof moviePlays === 'number' && moviePlays > 1 && (
                <span className="text-xs text-surface-500 tabular-nums">
                  {t('timeline.playCount', '{{count}} plays', { count: moviePlays })}
                </span>
              )}
              {typeof freedBytes === 'number' && freedBytes > 0 && (
                <span className="text-xs text-surface-500">{formatBytes(freedBytes)}</span>
              )}
              {details.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOpen((value) => !value)}
                  aria-expanded={open}
                  className="inline-flex items-center gap-1 text-xs text-surface-400 hover:text-surface-200 transition-colors"
                >
                  <ChevronRight
                    className={cn('w-3 h-3 transition-transform duration-200', open && 'rotate-90')}
                  />
                  {open
                    ? t('timeline.hideEpisodes', 'Hide episodes')
                    : t('timeline.showEpisodes', 'Show {{count}} episodes', { count: details.length })}
                </button>
              )}
            </div>

            {open && details.length > 0 && (
              <ul className="mt-2 space-y-1 animate-fade-down">
                {details.map((detail, index) => (
                  <li
                    key={`${detail.code}-${index}`}
                    className="flex items-baseline gap-2 text-xs text-surface-400"
                  >
                    <span className="text-2xs text-surface-500 tabular-nums w-12 flex-shrink-0">
                      {detail.code}
                    </span>
                    <span className="text-surface-300 truncate">{detail.title}</span>
                    {detail.meta && <span className="text-surface-500 flex-shrink-0">{detail.meta}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex-shrink-0 text-right">
            <p className="text-xs text-surface-400">{formatRelativeTime(entry.createdAt)}</p>
            <p className="text-2xs text-surface-600 mt-0.5">{formatDate(entry.createdAt)}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Memoised: the detail page re-renders on every tab switch, and re-rendering
 * the whole timeline there cost a frame on a phone. Every prop is either a
 * primitive or a react-query value that keeps its identity between renders, so
 * this bails out unless the activity itself changed.
 */
export const ActivityTimeline = memo(ActivityTimelineImpl);
