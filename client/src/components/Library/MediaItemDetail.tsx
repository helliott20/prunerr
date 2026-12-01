import { useMemo, useState } from 'react';
import { arrLinkFor, hasArrService as hasAnyArrService } from '@/lib/links';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Film,
  Tv,
  Eye,
  EyeOff,
  Shield,
  Trash2,
  ExternalLink,
  HardDrive,
  Calendar,
  Clock,
  BarChart3,
  Monitor,
  FileVideo,
  History,
  ListChecks,
  PlayCircle,
  Undo2,
} from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ActivityTimeline } from './ActivityTimeline';
import { DetailField } from './DetailField';
import { ViewersCard, type Viewer } from './ViewersCard';
import { SectionTabs, SectionPanel, type DetailSection } from './SectionTabs';
import { InfoIcon, EpisodesIcon, HistoryIcon } from '@/components/Layout/NavIcons';
import { SonarrSeriesPanel } from './SonarrSeriesPanel';
import { DeletionOptionsModal, type DeletionOptions } from './DeletionOptionsModal';
import {
  useLibraryItem,
  useItemActivity,
  useItemPlays,
  useMarkForDeletion,
  useRemoveFromQueue,
  useProtectItem,
  useUnprotectItem,
  useSettings,
  useSonarrDetail,
} from '@/hooks/useApi';
import { cn, formatBytes, formatRelativeTime, formatDate } from '@/lib/utils';
import type { DeletionAction, Settings } from '@/types';
import { DeleteNowModal } from '@/components/Queue/DeleteNowModal';

/**
 * Spreads the poster backdrop across the whole page as a soft ellipse rather
 * than a band down the top of it. The radii stop at the element's own edges, so
 * the tint has dissolved to nothing before it reaches any boundary — without
 * this it ends in a hard line beside the poster on any viewport wider than the
 * centred content column.
 */
const POSTER_BACKDROP_MASK =
  'radial-gradient(ellipse 50% 52% at 50% 20%, #000 0%, rgba(0,0,0,0.82) 34%, rgba(0,0,0,0.34) 66%, transparent 100%)';

// The server returns raw DB format for single items (snake_case fields)
// We normalize it here
interface RawMediaItem {
  id: number;
  title: string;
  type: 'movie' | 'show' | 'episode';
  year?: number;
  file_size?: number;
  poster_url?: string;
  plex_id?: string;
  sonarr_id?: number;
  arr_instance?: string | null;
  radarr_id?: number;
  tvdb_id?: number;
  tmdb_id?: number;
  imdb_id?: string;
  play_count?: number;
  watched_by?: string;
  last_watched_at?: string;
  added_at?: string;
  created_at?: string;
  status: string;
  is_protected?: boolean | number;
  protected_by_collection?: { id: number; title: string } | null;
  protection_reason?: string;
  resolution?: string;
  codec?: string;
  marked_at?: string;
  delete_after?: string;
  deletion_action?: DeletionAction | null;
  reset_overseerr?: boolean | number;
  file_path?: string;
  episode_count?: number | null;
  watched_episode_count?: number | null;
  watch_progress?: WatchProgress | null;
  in_progress_protected?: boolean;
  viewers?: Viewer[];
}

type WatchProgress = 'not_started' | 'in_progress' | 'stalled' | 'finished';

function normalizeItem(raw: RawMediaItem) {
  return {
    id: String(raw.id),
    numericId: raw.id,
    title: raw.title,
    type: (raw.type === 'show' || raw.type === 'episode') ? ('tv' as const) : ('movie' as const),
    year: raw.year,
    size: raw.file_size || 0,
    posterUrl: raw.poster_url,
    plexId: raw.plex_id,
    sonarrId: raw.sonarr_id,
    radarrId: raw.radarr_id,
    arrInstance: raw.arr_instance ?? null,
    tvdbId: raw.tvdb_id,
    tmdbId: raw.tmdb_id,
    imdbId: raw.imdb_id,
    playCount: raw.play_count || 0,
    watchedBy: (() => {
      if (!raw.watched_by) return null;
      try {
        const parsed = typeof raw.watched_by === 'string' ? JSON.parse(raw.watched_by) : raw.watched_by;
        return Array.isArray(parsed) ? parsed.join(', ') : String(parsed);
      } catch { return String(raw.watched_by); }
    })(),
    lastWatched: raw.last_watched_at,
    addedAt: raw.added_at || raw.created_at,
    status: raw.status === 'pending_deletion' ? 'queued' : raw.status === 'monitored' ? 'active' : raw.status,
    isProtected: Boolean(raw.is_protected),
    protectedByCollection: raw.protected_by_collection || null,
    protectionReason: raw.protection_reason,
    watched: (raw.play_count || 0) > 0,
    resolution: raw.resolution,
    codec: raw.codec,
    markedAt: raw.marked_at,
    deleteAfter: raw.delete_after,
    deletionAction: raw.deletion_action ?? undefined,
    resetOverseerr: Boolean(raw.reset_overseerr),
    filePath: raw.file_path,
    createdAt: raw.created_at,
    episodeCount: raw.episode_count ?? null,
    watchedEpisodeCount: raw.watched_episode_count ?? null,
    watchProgress: raw.watch_progress ?? null,
    inProgressProtected: Boolean(raw.in_progress_protected),
    viewers: raw.viewers ?? [],
  };
}

function watchProgressLabel(progress: WatchProgress, t: TFunction<'library'>): string {
  switch (progress) {
    case 'not_started': return t('detail.progress.notStarted', 'Not started');
    case 'in_progress': return t('detail.progress.inProgress', 'In progress');
    case 'stalled': return t('detail.progress.stalled', 'Stalled');
    case 'finished': return t('detail.progress.finished', 'Finished');
  }
}

export default function MediaItemDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation('library');
  const [showDeletionModal, setShowDeletionModal] = useState(false);
  const [showDeleteNow, setShowDeleteNow] = useState(false);
  const [selectedSection, setSelectedSection] = useState('details');
  // The cover and the backdrop are the same file, so one load event fades
  // both in together rather than letting the artwork pop in.
  const [posterLoaded, setPosterLoaded] = useState(false);

  const queryClient = useQueryClient();
  const { data: rawItem, isLoading, isError, error, refetch } = useLibraryItem(id || '');
  const { data: activityEntries, isLoading: activityLoading } = useItemActivity(id || '');
  const { data: plays } = useItemPlays(id || '');
  const { data: settings } = useSettings();
  // Shares the Sonarr panel's query, so the timeline gets episode history for
  // free (react-query dedupes) and only for shows.
  const isShow = (rawItem as unknown as RawMediaItem | undefined)?.type !== 'movie';
  const { data: sonarrDetail } = useSonarrDetail(id || '', isShow);
  const deleteMutation = useMarkForDeletion();
  const protectMutation = useProtectItem();
  const unprotectMutation = useUnprotectItem();
  const removeFromQueueMutation = useRemoveFromQueue();

  // Normalize the raw server response
  const item = rawItem ? normalizeItem(rawItem as unknown as RawMediaItem) : null;

  const hasOverseerr = Boolean(settings?.services?.overseerr?.url);
  const hasArrService = hasAnyArrService(settings);

  const handleConfirmDeletion = (options: DeletionOptions) => {
    if (!item) return;
    deleteMutation.mutate(
      {
        id: item.id,
        options: {
          gracePeriodDays: options.gracePeriodDays,
          deletionAction: options.deletionAction,
          resetOverseerr: options.resetOverseerr,
        },
      },
      {
        onSuccess: () => {
          setShowDeletionModal(false);
          refetch();
          queryClient.invalidateQueries({ queryKey: ['activity', 'item', id] });
        },
      }
    );
  };

  const handleRemoveFromQueue = () => {
    if (!item) return;
    removeFromQueueMutation.mutate(item.id, {
      onSuccess: () => {
        refetch();
        queryClient.invalidateQueries({ queryKey: ['activity', 'item', id] });
      },
    });
  };

  const handleProtectToggle = () => {
    if (!item) return;
    const mutation = item.isProtected ? unprotectMutation : protectMutation;
    mutation.mutate(item.id, {
      onSuccess: () => {
        refetch();
        queryClient.invalidateQueries({ queryKey: ['activity', 'item', id] });
      },
    });
  };

  // Build external links
  const externalLinks = item ? buildExternalLinks(item, settings) : [];

  // One section on screen at a time, Details first.
  const isShowItem = item?.type === 'tv';
  // A primitive dep, so the React Compiler can keep this memo.
  const sonarrEpisodeCount = sonarrDetail?.totals?.episodeCount;
  const sections = useMemo<DetailSection[]>(() => {
    const list: DetailSection[] = [
      { id: 'details', label: t('detail.sections.details', 'Details'), icon: InfoIcon },
      { id: 'activity', label: t('detail.sections.activity', 'Activity'), icon: HistoryIcon },
    ];
    if (isShowItem) {
      list.push({
        id: 'episodes',
        label: t('detail.sections.episodes', 'Episodes'),
        icon: EpisodesIcon,
        ...(sonarrEpisodeCount !== undefined ? { count: sonarrEpisodeCount } : {}),
      });
    }
    return list;
  }, [isShowItem, sonarrEpisodeCount, t]);
  // Movies have no Episodes tab, so a stale 'episodes' id can't survive a
  // navigation between item types.
  const activeSection = sections.some((section) => section.id === selectedSection)
    ? selectedSection
    : 'details';

  if (isLoading) {
    return <DetailSkeleton />;
  }

  if (isError || !item) {
    return (
      <div className="space-y-6">
        <button
          onClick={() => navigate('/library')}
          className="flex items-center gap-2 text-surface-400 hover:text-surface-50 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('detail.backToLibrary', 'Back to Library')}
        </button>
        <Card className="p-12 text-center">
          <div className="p-4 rounded-2xl bg-ruby-500/10 inline-block mb-4">
            <Film className="w-8 h-8 text-ruby-text" />
          </div>
          <h2 className="text-lg font-semibold text-surface-50 mb-2">
            {isError ? t('detail.loadFailedTitle', 'Failed to load item') : t('detail.notFoundTitle', 'Item not found')}
          </h2>
          <p className="text-surface-400 text-sm mb-6">
            {isError
              ? (error as Error)?.message || t('detail.loadFailedDesc', 'An error occurred while loading this item.')
              : t('detail.notFoundDesc', 'This media item could not be found. It may have been deleted.')}
          </p>
          <Button variant="secondary" onClick={() => navigate('/library')}>
            {t('detail.returnToLibrary', 'Return to Library')}
          </Button>
        </Card>
      </div>
    );
  }

  const TypeIcon = item.type === 'movie' ? Film : Tv;
  const typeColor = item.type === 'movie' ? 'violet' : 'emerald';

  return (
    <div className="space-y-6 relative">
      {/* Ambient backdrop: the poster itself, blurred past recognition, so the
          page picks up the artwork's colour without needing to read its pixels
          (posters are cross-origin, which a canvas could not sample).

          See POSTER_BACKDROP_MASK for why the sides are feathered. */}
      {item.posterUrl && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -top-4 lg:-top-8 -left-4 lg:-left-8 -right-4 lg:-right-8 h-[900px] overflow-hidden z-0',
            'transition-opacity duration-700 ease-out motion-reduce:transition-none',
            posterLoaded ? 'opacity-100' : 'opacity-0'
          )}
          style={{ maskImage: POSTER_BACKDROP_MASK, WebkitMaskImage: POSTER_BACKDROP_MASK }}
        >
          <img
            src={item.posterUrl}
            alt=""
            className="w-full h-full object-cover scale-150 blur-3xl saturate-[1.2] opacity-40 dark:opacity-60"
            loading="eager"
            decoding="async"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-surface-950/20 via-surface-950/45 to-surface-950/70" />
        </div>
      )}

      {/* Back link */}
      <button
        onClick={() => navigate(-1)}
        className="relative z-10 inline-flex items-center gap-2 text-surface-400 hover:text-surface-50 transition-colors text-sm"
      >
        <ArrowLeft className="w-4 h-4" />
        {t('detail.backToLibrary', 'Back to Library')}
      </button>

      {/* Main content */}
      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-6">
        {/* Poster column */}
        <div className="space-y-4">
          {/* Full width would cost a phone its whole first screen before the
              title and tabs, so the cover is capped until the grid splits. */}
          <Card className="overflow-hidden max-w-[220px] mx-auto lg:max-w-none lg:mx-0">
            <div className="aspect-[2/3] relative">
              {item.posterUrl ? (
                <img
                  src={item.posterUrl}
                  alt={item.title}
                  ref={(node) => {
                    // A cached image can finish before React attaches onLoad.
                    if (node?.complete) setPosterLoaded(true);
                  }}
                  onLoad={() => setPosterLoaded(true)}
                  className={cn(
                    'w-full h-full object-cover',
                    'transition-opacity duration-700 ease-out motion-reduce:transition-none',
                    posterLoaded ? 'opacity-100' : 'opacity-0'
                  )}
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-surface-800 to-surface-900 flex items-center justify-center">
                  <div
                    className={cn(
                      'p-8 rounded-2xl',
                      typeColor === 'violet' ? 'bg-violet-500/10' : 'bg-emerald-500/10'
                    )}
                  >
                    <TypeIcon
                      className={cn(
                        'w-16 h-16',
                        typeColor === 'violet' ? 'text-violet-text/50' : 'text-emerald-text/50'
                      )}
                    />
                  </div>
                </div>
              )}

              {/* Status overlay */}
              {(item.status === 'queued' || item.status === 'deleted') && (
                <div
                  className={cn(
                    'absolute top-0 left-0 right-0 flex items-center justify-center gap-1.5 py-2 text-xs font-bold tracking-wide uppercase',
                    item.status === 'queued' && 'bg-ruby-600/95 text-white',
                    item.status === 'deleted' && 'bg-surface-700/95 text-surface-300'
                  )}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {item.status === 'queued' ? t('status.queuedForDeletion', 'Queued for Deletion') : t('status.deleted', 'Deleted')}
                </div>
              )}

              {/* Protected badge */}
              {item.isProtected && item.status !== 'queued' && item.status !== 'deleted' && (
                <div className="absolute top-3 left-3 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent-500/90 backdrop-blur-sm text-amber-950 text-xs font-semibold shadow-md shadow-black/30">
                  <Shield className="w-3.5 h-3.5" />
                  {item.protectedByCollection
                    ? t('detail.protectedVia', 'Protected via {{title}}', { title: item.protectedByCollection.title })
                    : t('status.protected', 'Protected')}
                </div>
              )}

              {/* Kept by the Safety setting while someone is watching it */}
              {!item.isProtected && item.inProgressProtected && item.status !== 'deleted' && (
                <div
                  className="absolute top-3 left-3 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-500/90 backdrop-blur-sm text-white text-xs font-semibold shadow-md shadow-black/30"
                  title={t('detail.inProgressHint', 'Someone is part-way through this show, so rules will leave it alone')}
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  {t('status.inProgress', 'In progress')}
                </div>
              )}
            </div>
          </Card>

          {/* Action buttons */}
          <div className="space-y-2">
            <Button
              variant={item.isProtected ? 'secondary' : 'primary'}
              className="w-full"
              onClick={handleProtectToggle}
              isLoading={protectMutation.isPending || unprotectMutation.isPending}
            >
              <Shield className="w-4 h-4" />
              {item.isProtected ? t('menu.removeProtection', 'Remove Protection') : t('menu.protectItem', 'Protect Item')}
            </Button>

            {!item.isProtected && item.status !== 'queued' && item.status !== 'deleted' && (
              <Button
                variant="danger"
                className="w-full"
                onClick={() => setShowDeletionModal(true)}
              >
                <Trash2 className="w-4 h-4" />
                {t('menu.markForDeletion', 'Mark for Deletion')}
              </Button>
            )}

            {/* Queued: undo it, or skip the grace period, without going to the Queue */}
            {item.status === 'queued' && (
              <>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={handleRemoveFromQueue}
                  isLoading={removeFromQueueMutation.isPending}
                >
                  <Undo2 className="w-4 h-4" />
                  {t('menu.removeFromQueue', 'Remove from Queue')}
                </Button>
                <Button
                  variant="danger"
                  className="w-full"
                  onClick={() => setShowDeleteNow(true)}
                  disabled={!hasArrService}
                  title={hasArrService ? undefined : t('menu.deleteNowDisabled', 'Configure Sonarr/Radarr in Settings to enable deletion')}
                >
                  <Trash2 className="w-4 h-4" />
                  {t('menu.deleteNow', 'Delete Now')}
                </Button>
              </>
            )}
          </div>

          {/* External links */}
          {externalLinks.length > 0 && (
            <Card className="p-4">
              <h3 className="text-xs font-medium text-surface-500 uppercase tracking-wider mb-3">
                {t('menu.openIn', 'Open in')}
              </h3>
              <div className="space-y-1">
                {externalLinks.map((link) => (
                  <a
                    key={link.name}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-surface-300 hover:bg-surface-800/80 hover:text-surface-50 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-surface-500" />
                    {link.name}
                  </a>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Details column */}
        <div className="space-y-6">
          <SectionTabs
            sections={sections}
            activeId={activeSection}
            onChange={setSelectedSection}
          />

          {/* Header */}
          <div>
            <div className="flex items-start gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-surface-50 leading-tight">{item.title}</h1>
            </div>
            <div className="flex items-center gap-3 mt-3 flex-wrap">
              <Badge variant={item.type === 'movie' ? 'movie' : 'tv'}>
                <TypeIcon className="w-3 h-3" />
                {item.type === 'movie' ? t('mediaType.movie', 'Movie') : t('mediaType.tvShow', 'TV Show')}
              </Badge>
              {item.year && (
                <span className="text-sm text-surface-400 font-medium">{item.year}</span>
              )}
              {item.status === 'queued' ? (
                <Badge variant="danger">{t('status.queued', 'Queued')}</Badge>
              ) : item.isProtected ? (
                <Badge variant="accent">{t('status.protected', 'Protected')}</Badge>
              ) : item.status === 'deleted' ? (
                <Badge variant="default">{t('status.deleted', 'Deleted')}</Badge>
              ) : (
                <Badge variant="success">{t('status.active', 'Active')}</Badge>
              )}
            </div>
          </div>

          {/* One panel per tab. All stay mounted; SectionPanel hides the
              inactive ones and plays the entrance on the one being revealed. */}
          <SectionPanel sectionId="details" isActive={activeSection === 'details'}>
            <Card className="p-6">
              <h2 className="text-sm font-semibold text-surface-300 uppercase tracking-wider mb-4">
                {t('detail.detailsHeading', 'Details')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <DetailField
                  icon={<HardDrive className="w-4 h-4" />}
                  label={t('detail.fileSize', 'File Size')}
                  value={formatBytes(item.size)}
                />
                <DetailField
                  icon={<Monitor className="w-4 h-4" />}
                  label={t('detail.resolution', 'Resolution')}
                  value={item.resolution ? `${item.resolution}${item.resolution.match(/\d$/) ? 'p' : ''}` : t('detail.unknown', 'Unknown')}
                />
                <DetailField
                  icon={<FileVideo className="w-4 h-4" />}
                  label={t('detail.codec', 'Codec')}
                  value={item.codec ? item.codec.toUpperCase() : t('detail.unknown', 'Unknown')}
                />
                <DetailField
                  icon={<BarChart3 className="w-4 h-4" />}
                  label={t('detail.playCount', 'Play Count')}
                  value={String(item.playCount)}
                />
                {item.type === 'tv' && item.watchedEpisodeCount !== null && item.episodeCount && (
                  <DetailField
                    icon={<ListChecks className="w-4 h-4" />}
                    label={t('detail.episodesWatched', 'Episodes Watched by Anyone')}
                    value={
                      item.watchProgress
                        ? t('detail.episodesWatchedWithProgress', '{{watched}} of {{total}} · {{progress}}', {
                            watched: Math.min(item.watchedEpisodeCount, item.episodeCount),
                            total: item.episodeCount,
                            progress: watchProgressLabel(item.watchProgress, t),
                          })
                        : t('detail.episodesWatchedValue', '{{watched}} of {{total}}', {
                            watched: Math.min(item.watchedEpisodeCount, item.episodeCount),
                            total: item.episodeCount,
                          })
                    }
                  />
                )}
                <DetailField
                  icon={item.watched ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  label={t('detail.lastWatched', 'Last Watched')}
                  value={
                    item.lastWatched
                      ? `${formatRelativeTime(item.lastWatched)} (${formatDate(item.lastWatched)})`
                      : t('detail.never', 'Never')
                  }
                />
                <DetailField
                  icon={<Calendar className="w-4 h-4" />}
                  label={t('detail.added', 'Added')}
                  value={item.addedAt ? formatDate(item.addedAt) : t('detail.unknown', 'Unknown')}
                />
                {item.watchedBy && item.viewers.length === 0 && (
                  <DetailField
                    icon={<Eye className="w-4 h-4" />}
                    label={t('detail.watchedBy', 'Watched By')}
                    value={item.watchedBy}
                    className="sm:col-span-2"
                  />
                )}
                {item.isProtected && item.protectionReason && (
                  <DetailField
                    icon={<Shield className="w-4 h-4" />}
                    label={t('detail.protectionReason', 'Protection Reason')}
                    value={item.protectionReason}
                    className="sm:col-span-2"
                  />
                )}
                {item.status === 'queued' && item.deleteAfter && (
                  <DetailField
                    icon={<Clock className="w-4 h-4" />}
                    label={t('detail.scheduledDeletion', 'Scheduled Deletion')}
                    value={`${formatRelativeTime(item.deleteAfter)} (${formatDate(item.deleteAfter)})`}
                    className="sm:col-span-2"
                    valueClassName="text-ruby-text"
                  />
                )}
              </div>
            </Card>
            {item.viewers.length > 0 && (
              <div className="mt-4">
                <ViewersCard viewers={item.viewers} episodeCount={item.episodeCount} isShow={item.type === 'tv'} />
              </div>
            )}
          </SectionPanel>

          <SectionPanel sectionId="activity" isActive={activeSection === 'activity'}>
            <Card className="p-6">
              <div className="flex items-center gap-2 mb-5">
                <History className="w-4 h-4 text-surface-400" />
                <h2 className="text-sm font-semibold text-surface-300 uppercase tracking-wider">
                  {t('detail.activityTimeline', 'Activity Timeline')}
                </h2>
              </div>
              <ActivityTimeline
                entries={activityEntries || []}
                isLoading={activityLoading}
                addedAt={item.addedAt}
                firstScannedAt={item.createdAt}
                {...(sonarrDetail?.history ? { sonarrHistory: sonarrDetail.history } : {})}
                {...(plays ? { plays } : {})}
                isShow={item.type === 'tv'}
              />
            </Card>
          </SectionPanel>

          {isShowItem && (
            <SectionPanel sectionId="episodes" isActive={activeSection === 'episodes'}>
              <SonarrSeriesPanel itemId={item.id} />
            </SectionPanel>
          )}
        </div>
      </div>

      {/* Deletion Options Modal */}
      <DeletionOptionsModal
        isOpen={showDeletionModal}
        onClose={() => setShowDeletionModal(false)}
        onConfirm={handleConfirmDeletion}
        item={{
          id: item.id,
          title: item.title,
          type: item.type,
          size: item.size,
          watched: item.watched,
          addedAt: item.addedAt || '',
          status: item.status as 'active' | 'queued' | 'protected' | 'deleted',
          isProtected: item.isProtected,
        }}
        isLoading={deleteMutation.isPending}
        showOverseerr={hasOverseerr}
        hasArrService={hasArrService}
      />

      <DeleteNowModal
        item={showDeleteNow ? {
          id: item.id,
          title: item.title,
          size: item.size,
          deletionAction: item.deletionAction,
          resetOverseerr: item.resetOverseerr,
        } : null}
        onClose={() => setShowDeleteNow(false)}
        onDeleted={() => {
          refetch();
          queryClient.invalidateQueries({ queryKey: ['activity', 'item', id] });
        }}
      />
    </div>
  );
}

// Loading skeleton
function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-5 w-32 bg-surface-800/80 rounded animate-pulse" />
      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-6">
        <div className="space-y-4">
          <div className="aspect-[2/3] rounded-2xl bg-surface-800/80 animate-pulse" />
          <div className="h-10 rounded-xl bg-surface-800/80 animate-pulse" />
        </div>
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="h-8 w-2/3 bg-surface-800/80 rounded animate-pulse" />
            <div className="flex gap-2">
              <div className="h-6 w-20 bg-surface-800/80 rounded-lg animate-pulse" />
              <div className="h-6 w-16 bg-surface-800/80 rounded-lg animate-pulse" />
            </div>
          </div>
          <div className="rounded-2xl bg-surface-900/80 border border-surface-700/50 p-6">
            <div className="grid grid-cols-2 gap-4">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-surface-800/80 animate-pulse" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-3 w-16 bg-surface-800/60 rounded animate-pulse" />
                    <div className="h-4 w-24 bg-surface-800/80 rounded animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl bg-surface-900/80 border border-surface-700/50 p-6">
            <div className="h-5 w-40 bg-surface-800/80 rounded animate-pulse mb-5" />
            <div className="space-y-4">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="flex gap-4">
                  <div className="w-10 h-10 rounded-xl bg-surface-800/80 animate-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-surface-800/80 rounded w-3/4 animate-pulse" />
                    <div className="h-3 bg-surface-800/50 rounded w-1/2 animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// External link builder (reused from MediaCard pattern)
interface ExternalLinkItem {
  name: string;
  url: string;
}

function buildExternalLinks(
  item: {
    plexId?: string;
    sonarrId?: number;
    radarrId?: number;
    arrInstance?: string | null;
    tmdbId?: number;
    imdbId?: string;
    type: 'movie' | 'tv';
  },
  settings?: Settings | null
): ExternalLinkItem[] {
  const links: ExternalLinkItem[] = [];
  if (!settings?.services) return links;
  const services = settings.services;

  if (services.plex?.url && item.plexId) {
    const plexUrl = services.plex.url.replace(/\/$/, '');
    links.push({
      name: 'Plex',
      url: `${plexUrl}/web/index.html#!/server/*/details?key=%2Flibrary%2Fmetadata%2F${item.plexId}`,
    });
  }

  const arrLink = arrLinkFor(item, settings);
  if (arrLink) links.push(arrLink);

  if (services.tracearr?.url) {
    const tracearrUrl = services.tracearr.url.replace(/\/$/, '');
    links.push({ name: 'Tracearr', url: `${tracearrUrl}/history` });
  } else if (services.tautulli?.url && item.plexId) {
    const tautulliUrl = services.tautulli.url.replace(/\/$/, '');
    links.push({ name: 'Tautulli', url: `${tautulliUrl}/info?rating_key=${item.plexId}` });
  }

  if (services.overseerr?.url && item.tmdbId) {
    const overseerrUrl = services.overseerr.url.replace(/\/$/, '');
    const overseerrType = item.type === 'movie' ? 'movie' : 'tv';
    links.push({ name: 'Seerr', url: `${overseerrUrl}/${overseerrType}/${item.tmdbId}` });
  }

  if (item.tmdbId) {
    const tmdbType = item.type === 'movie' ? 'movie' : 'tv';
    links.push({ name: 'TMDB', url: `https://www.themoviedb.org/${tmdbType}/${item.tmdbId}` });
  }

  if (item.imdbId) {
    links.push({ name: 'IMDb', url: `https://www.imdb.com/title/${item.imdbId}` });
  }

  return links;
}
