import React, { useState } from 'react';
import { arrLinkFor, hasArrService as hasAnyArrService } from '@/lib/links';
import { useTranslation } from 'react-i18next';
import { useNavigate, Link } from 'react-router-dom';
import { Film, Tv, Eye, EyeOff, Trash2, MoreVertical, Shield, Clock, ExternalLink, Check, Info, BarChart3, Undo2, PlayCircle } from 'lucide-react';
import { cn, formatBytes, formatRelativeTime } from '@/lib/utils';
import { useMarkForDeletion, useProtectItem, useUnprotectItem, useSettings } from '@/hooks/useApi';
import { DeletionOptionsModal, type DeletionOptions } from './DeletionOptionsModal';
import { useQueuedItemActions } from './useQueuedItemActions';
import type { MediaItem, Settings } from '@/types';

interface MediaCardProps {
  item: MediaItem;
  onRefetch: () => void;
  index?: number;
  isMenuOpen: boolean;
  onMenuToggle: () => void;
  onMenuClose: () => void;
  isSelected?: boolean;
  onToggleSelect?: (shiftKey?: boolean) => void;
  /** When false, selection is disabled and its affordances are hidden. */
  selectable?: boolean;
}

export default React.memo(function MediaCard({ item, onRefetch, index: _index = 0, isMenuOpen, onMenuToggle, onMenuClose, isSelected, onToggleSelect, selectable = true }: MediaCardProps) {
  const navigate = useNavigate();
  const { t } = useTranslation('library');
  const [imageLoaded, setImageLoaded] = useState(false);
  const [showDeletionModal, setShowDeletionModal] = useState(false);
  const deleteMutation = useMarkForDeletion();
  const protectMutation = useProtectItem();
  const unprotectMutation = useUnprotectItem();
  const { data: settings } = useSettings();
  const queued = useQueuedItemActions(item, { onDone: onRefetch, onMenuClose });

  // Build external URLs
  const externalLinks = buildExternalLinks(item, settings);

  // Check if services are configured
  const hasOverseerr = Boolean(settings?.services?.overseerr?.url);
  const hasArrService = hasAnyArrService(settings);

  const handleMarkForDeletion = () => {
    onMenuClose();
    setShowDeletionModal(true);
  };

  const handleConfirmDeletion = (options: DeletionOptions) => {
    deleteMutation.mutate({
      id: item.id,
      options: {
        gracePeriodDays: options.gracePeriodDays,
        deletionAction: options.deletionAction,
        resetOverseerr: options.resetOverseerr,
      },
    }, {
      onSuccess: () => {
        setShowDeletionModal(false);
        onRefetch();
      },
    });
  };

  const handleProtect = () => {
    const mutation = item.isProtected ? unprotectMutation : protectMutation;
    mutation.mutate(item.id, {
      onSuccess: () => {
        onMenuClose();
        onRefetch();
      },
    });
  };

  const TypeIcon = item.type === 'movie' ? Film : Tv;
  const typeColor = item.type === 'movie' ? 'violet' : 'emerald';
  const hasStatusStrip = item.status === 'queued' || item.status === 'deleted';

  const handleCardClick = (e: React.MouseEvent) => {
    // Don't select if clicking on menu button or menu items
    const target = e.target as HTMLElement;
    if (target.closest('[data-menu-trigger]') || target.closest('[data-menu-content]')) {
      return;
    }
    if (!selectable) return;
    onToggleSelect?.(e.shiftKey);
  };

  return (
    <div
      onClick={handleCardClick}
      className={cn(
        "group relative rounded-2xl bg-surface-900/80 border transition-all duration-300 ease-out select-none",
        selectable ? "cursor-pointer" : "cursor-default",
        "hover:shadow-2xl hover:shadow-black/15 hover:-translate-y-1 hover:scale-[1.02]",
        isMenuOpen && "z-50",
        isSelected
          ? "border-accent-500 ring-2 ring-accent-500/30 bg-accent-500/5"
          : item.isProtected
            ? "border-accent-500/30 hover:border-accent-500/50"
            : "border-surface-700/50 hover:border-accent-500/50"
      )}
    >
      {/* Poster Container - overflow hidden only here so menu can escape */}
      <div className="aspect-[2/3] relative overflow-hidden rounded-t-2xl">
        {/* Loading skeleton */}
        {!imageLoaded && item.posterUrl && (
          <div className="absolute inset-0 skeleton-shimmer" />
        )}

        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            className={cn(
              'w-full h-full object-cover transition-all duration-500',
              imageLoaded ? 'opacity-100 scale-100' : 'opacity-0 scale-105'
            )}
            decoding="async"
            loading="lazy"
            onLoad={() => setImageLoaded(true)}
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-surface-800 to-surface-900 flex items-center justify-center">
            <div className={cn(
              'p-6 rounded-2xl',
              typeColor === 'violet' ? 'bg-violet-500/10' : 'bg-emerald-500/10'
            )}>
              <TypeIcon className={cn(
                'w-12 h-12',
                typeColor === 'violet' ? 'text-violet-text/50' : 'text-emerald-text/50'
              )} />
            </div>
          </div>
        )}

        {/* Gradient overlays */}
        <div className="absolute inset-0 bg-gradient-to-t from-surface-950 via-transparent to-transparent opacity-60" />
        <div className="absolute inset-0 bg-gradient-to-t from-surface-950 via-surface-950/60 to-transparent opacity-0 group-hover:opacity-90 transition-opacity duration-300" />

        {/* Hover detail button - navigates to item detail page */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-300 transform group-hover:scale-100 scale-90 pointer-events-none">
          <button
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/library/${item.id}`);
            }}
            className="p-3.5 rounded-full bg-surface-900/80 shadow-lg shadow-black/15 backdrop-blur-md border border-surface-600/40 hover:bg-surface-800/90 hover:border-surface-500/50 transition-colors pointer-events-auto z-10"
          >
            <Info className="w-5 h-5 text-surface-200" />
          </button>
        </div>

        {/* Status strip - full width across top of poster */}
        {(item.status === 'queued' || item.status === 'deleted') && (
          <div className={cn(
            "absolute top-0 left-0 right-0 z-10 flex items-center justify-center gap-1.5 py-1.5 text-2xs font-bold tracking-wide uppercase",
            item.status === 'queued' && "bg-ruby-600/95 text-white",
            item.status === 'deleted' && "bg-surface-700/95 text-surface-300",
          )}>
            {item.status === 'queued' && <><Trash2 className="w-3 h-3" /> {t('status.queuedForDeletion', 'Queued for Deletion')}</>}
            {item.status === 'deleted' && <><Trash2 className="w-3 h-3" /> {t('status.deleted', 'Deleted')}</>}
          </div>
        )}

        {/* Protected badge removed from poster — shown in card footer instead */}

        {/* Selection indicator - top left, shifts down when status strip present */}
        {selectable && (
          <div
            className={cn(
              "absolute left-3 z-20 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all pointer-events-none",
              hasStatusStrip ? "top-9" : "top-3",
              isSelected
                ? "bg-accent-500 border-accent-500 opacity-100 scale-100 shadow-md shadow-black/15"
                : "bg-surface-900/80 border-surface-400 opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100"
            )}
          >
            {isSelected ? (
              <Check className="w-4 h-4 text-white" />
            ) : (
              <div className="w-2 h-2 rounded-full bg-surface-400 opacity-0 group-hover:opacity-50" />
            )}
          </div>
        )}

        {/* Hover overlay for selection feedback */}
        {selectable && (
          <div className={cn(
            "absolute inset-0 pointer-events-none transition-opacity duration-200",
            isSelected
              ? "bg-accent-500/10"
              : "bg-accent-500/0 group-hover:bg-accent-500/5"
          )} />
        )}

        {/* Watch status indicator - top right, shifts down when status strip present */}
        <div className={cn(
          "absolute right-3 z-10 transition-opacity duration-200",
          hasStatusStrip ? "top-9" : "top-3",
          isMenuOpen ? "opacity-0" : "opacity-100 group-hover:opacity-0"
        )}>
          {item.watched ? (
            <div className="p-1.5 rounded-lg bg-emerald-500/20 backdrop-blur-sm border border-emerald-500/30">
              {/* On the artwork rather than a theme surface, so it stays
                  light-on-dark in both themes. */}
              <Eye className="w-3.5 h-3.5 text-emerald-400" />
            </div>
          ) : (
            <div className="p-1.5 rounded-lg bg-surface-800/80 backdrop-blur-sm border border-surface-700/50">
              <EyeOff className="w-3.5 h-3.5 text-surface-500" />
            </div>
          )}
        </div>

        {/* Menu button - appears on hover, replaces watch status position */}
        <button
          data-menu-trigger
          onClick={(e) => {
            e.stopPropagation();
            onMenuToggle();
          }}
          className={cn(
            "absolute right-3 p-1.5 rounded-lg bg-surface-800/90 backdrop-blur-sm border border-surface-700/50 transition-all duration-200 hover:bg-surface-700/90 hover:border-surface-600/50 z-20",
            hasStatusStrip ? "top-9" : "top-3",
            isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          )}
        >
          <MoreVertical className="w-4 h-4 text-surface-300" />
        </button>

        {/* Bottom info overlay - appears on hover */}
        <div className="absolute bottom-0 left-0 right-0 p-4 transform translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out">
          <div className="flex items-center justify-between text-xs">
            <span className="text-surface-400 flex items-center gap-1.5">
              <Clock className="w-3 h-3" />
              {item.lastWatched ? formatRelativeTime(item.lastWatched) : t('card.neverWatched', 'Never watched')}
            </span>
            <span className="text-surface-300 font-medium">{formatBytes(item.size)}</span>
          </div>
        </div>
      </div>

      {/* Dropdown menu - positioned from card root, escapes poster overflow */}
      {isMenuOpen && (
        <div data-menu-content className="absolute top-12 right-3 z-40 bg-surface-800/95 backdrop-blur-xl border border-surface-700/50 rounded-xl shadow-2xl shadow-black/15 py-1.5 min-w-[160px] max-h-[320px] overflow-y-auto animate-fade-down">
            {/* External Links */}
            {externalLinks.length > 0 && (
              <>
                <div className="px-4 py-1.5 text-xs font-medium text-surface-500 uppercase tracking-wider">
                  {t('menu.openIn', 'Open in')}
                </div>
                {externalLinks.map((link) => (
                  <a
                    key={link.name}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-4 py-2.5 text-left text-sm text-surface-300 hover:bg-surface-700/50 flex items-center gap-3 transition-colors"
                    onClick={onMenuClose}
                  >
                    <ExternalLink className="w-4 h-4 text-surface-400" />
                    {link.name}
                  </a>
                ))}
                <div className="border-t border-surface-700/50 my-1" />
              </>
            )}
            {/* Actions */}
            {!item.isProtected && item.status !== 'queued' && item.status !== 'deleted' && (
              <button
                onClick={handleMarkForDeletion}
                disabled={deleteMutation.isPending}
                className="w-full px-4 py-2.5 text-left text-sm text-surface-300 hover:bg-ruby-500/10 hover:text-ruby-text flex items-center gap-3 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {t('menu.markForDeletion', 'Mark for Deletion')}
              </button>
            )}
            <button
              onClick={handleProtect}
              disabled={protectMutation.isPending || unprotectMutation.isPending}
              className={cn(
                "w-full px-4 py-2.5 text-left text-sm flex items-center gap-3 transition-colors disabled:opacity-50",
                item.isProtected
                  ? "text-surface-300 hover:bg-amber-500/10 hover:text-accent-text"
                  : "text-surface-300 hover:bg-accent-500/10 hover:text-accent-text-hover"
              )}
            >
              <Shield className="w-4 h-4" />
              {item.isProtected ? t('menu.removeProtection', 'Remove Protection') : t('menu.protectItem', 'Protect Item')}
            </button>
            {item.status === 'queued' && (
              <>
                <button
                  onClick={queued.removeFromQueue}
                  disabled={queued.isRemoving}
                  className="w-full px-4 py-2.5 text-left text-sm text-surface-300 hover:bg-surface-700/50 hover:text-surface-50 flex items-center gap-3 transition-colors disabled:opacity-50"
                >
                  <Undo2 className="w-4 h-4" />
                  {t('menu.removeFromQueue', 'Remove from Queue')}
                </button>
                <button
                  onClick={queued.deleteNow}
                  disabled={!hasArrService}
                  title={hasArrService ? undefined : t('menu.deleteNowDisabled', 'Configure Sonarr/Radarr in Settings to enable deletion')}
                  className="w-full px-4 py-2.5 text-left text-sm text-ruby-text hover:bg-ruby-500/10 flex items-center gap-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-4 h-4" />
                  {t('menu.deleteNow', 'Delete Now')}
                </button>
              </>
            )}
        </div>
      )}
      {queued.modal}

      {/* Card Footer */}
      <div className="p-4 relative">
        {/* Subtle glow effect based on type */}
        <div className={cn(
          'absolute inset-x-0 top-0 h-px',
          typeColor === 'violet'
            ? 'bg-gradient-to-r from-transparent via-violet-500/30 to-transparent'
            : 'bg-gradient-to-r from-transparent via-emerald-500/30 to-transparent'
        )} />

        <Link
          to={`/library/${item.id}`}
          onClick={(e) => e.stopPropagation()}
          className="text-sm font-display font-semibold text-surface-100 line-clamp-2 leading-snug hover:text-accent-text-hover transition-colors block"
        >
          {item.title}
        </Link>

        <div className="mt-2.5 flex items-center gap-2 flex-wrap">
          <span className={cn(
            'badge text-2xs',
            typeColor === 'violet' ? 'badge-violet' : 'badge-emerald'
          )}>
            <TypeIcon className="w-3 h-3" />
            {item.type === 'movie' ? t('mediaType.movie', 'Movie') : t('mediaType.tvShow', 'TV Show')}
          </span>
          {item.year && (
            <span className="text-xs text-surface-500 font-medium">{item.year}</span>
          )}
          {item.isProtected && item.status !== 'queued' && item.status !== 'deleted' && (
            <Link
              to={item.protectedByCollection ? `/collections/${item.protectedByCollection.id}` : `/library/${item.id}`}
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-500/15 text-accent-text text-2xs font-semibold hover:bg-accent-500/25 transition-colors"
              title={item.protectedByCollection ? t('card.protectedVia', 'Via: {{title}}', { title: item.protectedByCollection.title }) : t('card.individuallyProtected', 'Individually protected')}
            >
              <Shield className="w-3 h-3" />
              {t('status.protected', 'Protected')}
            </Link>
          )}
          {item.inProgressProtected && !item.isProtected && item.status !== 'queued' && item.status !== 'deleted' && (
            <span
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-violet-500/15 text-violet-text text-2xs font-semibold"
              title={t('detail.inProgressHint', 'Someone is part-way through this show, so rules will leave it alone')}
            >
              <PlayCircle className="w-3 h-3" />
              {t('status.inProgress', 'In progress')}
            </span>
          )}
        </div>

        {/* Play count indicator */}
        {item.playCount !== undefined && item.playCount > 0 && (
          <div className="mt-2 flex items-center gap-1.5 text-2xs text-surface-500">
            <BarChart3 className="w-3 h-3" />
            <span>{t('card.plays', '{{count}} plays', { count: item.playCount })}</span>
          </div>
        )}
      </div>

      {/* Deletion Options Modal */}
      <DeletionOptionsModal
        isOpen={showDeletionModal}
        onClose={() => setShowDeletionModal(false)}
        onConfirm={handleConfirmDeletion}
        item={item}
        isLoading={deleteMutation.isPending}
        showOverseerr={hasOverseerr}
        hasArrService={hasArrService}
      />
    </div>
  );
}, (prev, next) => {
  return (
    prev.item.id === next.item.id &&
    prev.item.status === next.item.status &&
    prev.item.isProtected === next.item.isProtected &&
    prev.item.inProgressProtected === next.item.inProgressProtected &&
    prev.isMenuOpen === next.isMenuOpen &&
    prev.isSelected === next.isSelected &&
    prev.selectable === next.selectable &&
    prev.index === next.index
  );
});

// Helper to build external links based on available IDs and settings
interface ExternalLinkItem {
  name: string;
  url: string;
}

function buildExternalLinks(item: MediaItem, settings?: Settings | null): ExternalLinkItem[] {
  const links: ExternalLinkItem[] = [];

  if (!settings?.services) return links;

  const services = settings.services;

  // Plex link
  if (services.plex?.url && item.plexId) {
    const plexUrl = services.plex.url.replace(/\/$/, '');
    links.push({
      name: 'Plex',
      url: `${plexUrl}/web/index.html#!/server/*/details?key=%2Flibrary%2Fmetadata%2F${item.plexId}`,
    });
  }

  // Sonarr (shows) or Radarr (movies), in the instance the item belongs to
  const arrLink = arrLinkFor(item, settings);
  if (arrLink) links.push(arrLink);

  // Watch history provider link (Tracearr or Tautulli — whichever is configured)
  if (services.tracearr?.url) {
    const tracearrUrl = services.tracearr.url.replace(/\/$/, '');
    links.push({
      name: 'Tracearr',
      url: `${tracearrUrl}/history`,
    });
  } else if (services.tautulli?.url && item.plexId) {
    const tautulliUrl = services.tautulli.url.replace(/\/$/, '');
    links.push({
      name: 'Tautulli',
      url: `${tautulliUrl}/info?rating_key=${item.plexId}`,
    });
  }

  // Overseerr link
  if (services.overseerr?.url && item.tmdbId) {
    const overseerrUrl = services.overseerr.url.replace(/\/$/, '');
    const overseerrType = item.type === 'movie' ? 'movie' : 'tv';
    links.push({
      name: 'Seerr',
      url: `${overseerrUrl}/${overseerrType}/${item.tmdbId}`,
    });
  }

  // TMDB link
  if (item.tmdbId) {
    const tmdbType = item.type === 'movie' ? 'movie' : 'tv';
    links.push({
      name: 'TMDB',
      url: `https://www.themoviedb.org/${tmdbType}/${item.tmdbId}`,
    });
  }

  // IMDB link
  if (item.imdbId) {
    links.push({
      name: 'IMDb',
      url: `https://www.imdb.com/title/${item.imdbId}`,
    });
  }

  return links;
}
