import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { arrLinkFor, hasArrService as hasAnyArrService } from '@/lib/links';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  Film,
  Tv,
  Eye,
  EyeOff,
  ChevronUp,
  ChevronDown,
  Trash2,
  Shield,
  MoreHorizontal,
  ExternalLink,
  Check,
  Undo2,
  PlayCircle,
} from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { formatBytes, formatDate } from '@/lib/utils';
import { useMarkForDeletion, useProtectItem, useUnprotectItem, useSettings } from '@/hooks/useApi';
import { DeletionOptionsModal, type DeletionOptions } from './DeletionOptionsModal';
import { useQueuedItemActions } from './useQueuedItemActions';
import type { MediaItem, Settings } from '@/types';

interface MediaTableProps {
  items: MediaItem[];
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  onSort: (column: string) => void;
  onRefetch: () => void;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string, shiftKey?: boolean) => void;
  onSelectAll?: () => void;
  /** When false, selection is disabled and its affordances are hidden. */
  selectable?: boolean;
}

export default function MediaTable({
  items,
  sortBy,
  sortOrder,
  onSort,
  onRefetch,
  selectedIds = new Set(),
  onToggleSelect,
  onSelectAll,
  selectable = true,
}: MediaTableProps) {
  const { t } = useTranslation('library');
  // Track which row's menu is open (by item ID)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const handleMenuToggle = (itemId: string) => {
    setOpenMenuId(openMenuId === itemId ? null : itemId);
  };

  const handleMenuClose = () => {
    setOpenMenuId(null);
  };

  const hasSelection = selectedIds.size > 0;
  const allSelected = items.length > 0 && items.every(item => selectedIds.has(item.id));
  const someSelected = items.some(item => selectedIds.has(item.id));

  return (
    <div className="card overflow-hidden relative">
      {/* Global overlay to close menu when clicking outside */}
      {openMenuId !== null && (
        <div
          className="fixed inset-0 z-10"
          onClick={handleMenuClose}
        />
      )}

      {/* Mobile card layout */}
      <div className="sm:hidden divide-y divide-surface-800/50">
        {items.length > 0 ? items.map((item) => (
          <MobileMediaCard
            key={item.id}
            item={item}
            onRefetch={onRefetch}
            isMenuOpen={openMenuId === item.id}
            onMenuToggle={() => handleMenuToggle(item.id)}
            onMenuClose={handleMenuClose}
            isSelected={selectedIds.has(item.id)}
            hasSelection={hasSelection}
            onToggleSelect={(shiftKey) => onToggleSelect?.(item.id, shiftKey)}
            selectable={selectable}
          />
        )) : (
          <div className="px-4 py-12 text-center text-surface-400">{t('table.noItemsFound', 'No items found')}</div>
        )}
      </div>

      {/* Desktop table layout */}
      <div className="hidden sm:block overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th className="w-12">
                <div className="w-5 h-5 flex items-center justify-center">
                  {selectable && hasSelection ? (
                    <div
                      onClick={onSelectAll}
                      className={`w-5 h-5 rounded border-2 flex items-center justify-center cursor-pointer transition-all ${
                        allSelected
                          ? 'bg-accent-500 border-accent-500'
                          : someSelected
                            ? 'border-accent-500 bg-accent-500/30'
                            : 'border-surface-500 hover:border-surface-400'
                      }`}
                    >
                      {(allSelected || someSelected) && <Check className="w-3 h-3 text-white" />}
                    </div>
                  ) : (
                    <span className="text-surface-600 text-xs">#</span>
                  )}
                </div>
              </th>
              <SortableHeader
                label={t('table.title', 'Title')}
                column="title"
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={onSort}
              />
              <SortableHeader
                label={t('table.type', 'Type')}
                column="type"
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={onSort}
              />
              <SortableHeader
                label={t('table.size', 'Size')}
                column="size"
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={onSort}
              />
              <SortableHeader
                label={t('table.lastWatched', 'Last Watched')}
                column="lastWatched"
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={onSort}
              />
              <th>{t('table.status', 'Status')}</th>
              <th className="w-12"></th>
            </tr>
          </thead>
          <tbody>
            {items.length > 0 ? (
              items.map((item) => (
                <MediaRow
                  key={item.id}
                  item={item}
                  onRefetch={onRefetch}
                  isMenuOpen={openMenuId === item.id}
                  onMenuToggle={() => handleMenuToggle(item.id)}
                  onMenuClose={handleMenuClose}
                  isSelected={selectedIds.has(item.id)}
                  hasSelection={hasSelection}
                  onToggleSelect={(shiftKey) => onToggleSelect?.(item.id, shiftKey)}
                  selectable={selectable}
                />
              ))
            ) : (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-surface-400">
                  {t('table.noItemsFound', 'No items found')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface SortableHeaderProps {
  label: string;
  column: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  onSort: (column: string) => void;
}

function SortableHeader({
  label,
  column,
  sortBy,
  sortOrder,
  onSort,
}: SortableHeaderProps) {
  const isActive = sortBy === column;

  return (
    <th
      className="cursor-pointer hover:bg-surface-800 select-none"
      onClick={() => onSort(column)}
    >
      <div className="flex items-center gap-1">
        {label}
        <span className="text-surface-500">
          {isActive ? (
            sortOrder === 'asc' ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )
          ) : (
            <ChevronUp className="w-4 h-4 opacity-0" />
          )}
        </span>
      </div>
    </th>
  );
}

interface MediaRowProps {
  item: MediaItem;
  onRefetch: () => void;
  isMenuOpen: boolean;
  onMenuToggle: () => void;
  onMenuClose: () => void;
  isSelected?: boolean;
  hasSelection?: boolean;
  onToggleSelect?: (shiftKey?: boolean) => void;
  /** When false, selection is disabled and its affordances are hidden. */
  selectable?: boolean;
}

function MediaRow({ item, onRefetch, isMenuOpen, onMenuToggle, onMenuClose, isSelected, hasSelection, onToggleSelect, selectable = true }: MediaRowProps) {
  const { t } = useTranslation('library');
  const [showDeletionModal, setShowDeletionModal] = useState(false);
  const deleteMutation = useMarkForDeletion();
  const protectMutation = useProtectItem();
  const unprotectMutation = useUnprotectItem();
  const { data: settings } = useSettings();
  const queued = useQueuedItemActions(item, { onDone: onRefetch, onMenuClose });
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  const TypeIcon = item.type === 'movie' ? Film : Tv;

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

  const handleRowClick = (e: React.MouseEvent) => {
    // Don't select if clicking on menu button, menu content, or links
    const target = e.target as HTMLElement;
    if (target.closest('[data-menu-trigger]') || target.closest('[data-menu-content]') || target.closest('a')) {
      return;
    }
    if (!selectable) return;
    onToggleSelect?.(e.shiftKey);
  };

  return (
    <tr
      onClick={handleRowClick}
      className={`group cursor-pointer transition-all duration-150 select-none ${isMenuOpen ? 'relative z-20' : ''} ${
        isSelected
          ? 'bg-accent-500/10 hover:bg-accent-500/15'
          : 'hover:bg-surface-800/50'
      }`}
    >
      {/* Selection checkbox - visible on hover or when selected/hasSelection */}
      <td className="w-12">
        {selectable && (
          <div className={`transition-all duration-150 ${
            isSelected
              ? 'opacity-100'
              : hasSelection
                ? 'opacity-70'
                : 'opacity-0 group-hover:opacity-100'
          }`}>
            <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
              isSelected
                ? 'bg-accent-500 border-accent-500'
                : 'border-surface-500 group-hover:border-surface-400'
            }`}>
              {isSelected && <Check className="w-3 h-3 text-white" />}
            </div>
          </div>
        )}
      </td>
      {/* Title */}
      <td>
        <div className="flex items-center gap-3">
          {item.posterUrl ? (
            <img
              src={item.posterUrl}
              alt=""
              className="w-10 h-14 object-cover rounded"
            />
          ) : (
            <div className="w-10 h-14 bg-surface-800 rounded flex items-center justify-center">
              <TypeIcon className="w-5 h-5 text-surface-600" />
            </div>
          )}
          <div className="min-w-0">
            <Link
              to={`/library/${item.id}`}
              className="font-medium text-surface-50 truncate max-w-xs block hover:text-accent-text-hover transition-colors"
              onClick={(e) => e.stopPropagation()}
            >
              {item.title}
            </Link>
            <div className="flex items-center gap-2 mt-0.5">
              {item.year && (
                <span className="text-xs text-surface-400">{item.year}</span>
              )}
              {item.isProtected && (
                <Shield className="w-3 h-3 text-accent-text" />
              )}
            </div>
          </div>
        </div>
      </td>

      {/* Type */}
      <td>
        <Badge variant={item.type}>{item.type === 'movie' ? t('mediaType.movie', 'Movie') : t('mediaType.tvShow', 'TV Show')}</Badge>
      </td>

      {/* Size */}
      <td>
        {formatBytes(item.size)}
      </td>

      {/* Last Watched */}
      <td>
        <div className="flex items-center gap-2">
          {item.watched ? (
            <>
              <Eye className="w-4 h-4 text-emerald-text" />
              <span className="text-sm text-surface-300">
                {item.lastWatched ? formatDate(item.lastWatched) : t('table.watched', 'Watched')}
              </span>
            </>
          ) : (
            <>
              <EyeOff className="w-4 h-4 text-surface-500" />
              <span className="text-sm text-surface-500">{t('detail.never', 'Never')}</span>
            </>
          )}
        </div>
      </td>

      {/* Status */}
      <td>
        {item.status === 'queued' ? (
          <Badge variant="danger">{t('status.queued', 'Queued')}</Badge>
        ) : item.status === 'protected' ? (
          <Badge variant="accent">{t('status.protected', 'Protected')}</Badge>
        ) : item.status === 'deleted' ? (
          <Badge variant="default">{t('status.deleted', 'Deleted')}</Badge>
        ) : item.inProgressProtected && !item.isProtected ? (
          <InProgressBadge />
        ) : (
          <Badge variant="success">{t('status.active', 'Active')}</Badge>
        )}
      </td>

      {/* Actions */}
      <td className="relative">
        <button
          ref={menuTriggerRef}
          data-menu-trigger
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-label={t('menu.actions', 'Actions')}
          onClick={(e) => {
            e.stopPropagation();
            onMenuToggle();
          }}
          className="p-1.5 rounded hover:bg-surface-700 transition-colors"
        >
          <MoreHorizontal className="w-4 h-4 text-surface-400" />
        </button>

        {isMenuOpen && (
          <FloatingRowMenu anchorRef={menuTriggerRef} onClose={onMenuClose}>
              {/* External Links */}
              {externalLinks.length > 0 && (
                <>
                  <div className="px-3 py-1.5 text-xs font-medium text-surface-500 uppercase tracking-wider">
                    {t('menu.openIn', 'Open in')}
                  </div>
                  {externalLinks.map((link) => (
                    <a
                      key={link.name}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full px-3 py-2 text-left text-sm text-surface-200 hover:bg-surface-700 flex items-center gap-2"
                      onClick={onMenuClose}
                    >
                      <ExternalLink className="w-4 h-4 text-surface-400" />
                      {link.name}
                    </a>
                  ))}
                  <div className="border-t border-surface-700 my-1" />
                </>
              )}

              {/* Actions */}
              {!item.isProtected && item.status !== 'queued' && (
                <button
                  onClick={handleMarkForDeletion}
                  className="w-full px-3 py-2 text-left text-sm text-surface-200 hover:bg-surface-700 flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4 text-ruby-text" />
                  {t('menu.markForDeletion', 'Mark for Deletion')}
                </button>
              )}
              <button
                onClick={handleProtect}
                className="w-full px-3 py-2 text-left text-sm text-surface-200 hover:bg-surface-700 flex items-center gap-2"
              >
                <Shield className="w-4 h-4 text-accent-text" />
                {item.isProtected ? t('menu.removeProtection', 'Remove Protection') : t('menu.protect', 'Protect')}
              </button>
              {item.status === 'queued' && (
                <>
                  <div className="border-t border-surface-700 my-1" />
                  <button
                    onClick={queued.removeFromQueue}
                    disabled={queued.isRemoving}
                    className="w-full px-3 py-2 text-left text-sm text-surface-200 hover:bg-surface-700 flex items-center gap-2 disabled:opacity-50"
                  >
                    <Undo2 className="w-4 h-4 text-surface-400" />
                    {t('menu.removeFromQueue', 'Remove from Queue')}
                  </button>
                  <button
                    onClick={queued.deleteNow}
                    disabled={!hasArrService}
                    title={hasArrService ? undefined : t('menu.deleteNowDisabled', 'Configure Sonarr/Radarr in Settings to enable deletion')}
                    className="w-full px-3 py-2 text-left text-sm text-ruby-text hover:bg-surface-700 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-4 h-4" />
                    {t('menu.deleteNow', 'Delete Now')}
                  </button>
                </>
              )}
          </FloatingRowMenu>
        )}
        {queued.modal}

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
      </td>
    </tr>
  );
}

function InProgressBadge() {
  const { t } = useTranslation('library');
  return (
    <Badge
      variant="violet"
      title={t('detail.inProgressHint', 'Someone is part-way through this show, so rules will leave it alone')}
    >
      <PlayCircle className="w-3 h-3" />
      {t('status.inProgress', 'In progress')}
    </Badge>
  );
}

/**
 * The row's action menu, portalled to <body> and placed `fixed` next to its
 * trigger. Inside the table it was clipped by the scroll container, which
 * made a short (1-3 row) table scroll instead of showing the menu. It opens
 * upwards when there isn't room below.
 */
function FloatingRowMenu({ anchorRef, onClose, children }: { anchorRef: RefObject<HTMLElement>; onClose: () => void; children: ReactNode }) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Close on a click anywhere outside the menu and its trigger (the trigger
  // toggles it itself), or on Escape.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        anchorRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [anchorRef, onClose]);

  useLayoutEffect(() => {
    const place = () => {
      const anchor = anchorRef.current;
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      const r = anchor.getBoundingClientRect();
      const gap = 4;
      const pad = 8;
      const below = window.innerHeight - r.bottom;
      const up = below < menu.offsetHeight + gap + pad && r.top > below;
      const top = up ? r.top - gap - menu.offsetHeight : r.bottom + gap;
      const left = Math.min(Math.max(pad, r.right - menu.offsetWidth), window.innerWidth - menu.offsetWidth - pad);
      menu.style.top = `${Math.max(pad, top)}px`;
      menu.style.left = `${left}px`;
      menu.style.visibility = 'visible';
    };
    place();
    // Capture phase: the app scrolls <main>, not the window.
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchorRef]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      data-menu-content
      style={{ position: 'fixed', top: 0, left: 0, visibility: 'hidden' }}
      className="z-50 bg-surface-800 border border-surface-700 rounded-lg shadow-xl py-1 min-w-[180px]"
    >
      {children}
    </div>,
    document.body
  );
}

// ────────────────── Mobile Card Layout ──────────────────

function MobileMediaCard({ item, onRefetch, isMenuOpen, onMenuToggle, onMenuClose, isSelected, hasSelection, onToggleSelect, selectable = true }: MediaRowProps) {
  const { t } = useTranslation('library');
  const [showDeletionModal, setShowDeletionModal] = useState(false);
  const deleteMutation = useMarkForDeletion();
  const protectMutation = useProtectItem();
  const unprotectMutation = useUnprotectItem();
  const { data: settings } = useSettings();
  const queued = useQueuedItemActions(item, { onDone: onRefetch, onMenuClose });
  const TypeIcon = item.type === 'movie' ? Film : Tv;
  const hasOverseerr = Boolean(settings?.services?.overseerr?.url);
  const hasArrService = hasAnyArrService(settings);

  const handleCardClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-menu-trigger]') || target.closest('[data-menu-content]') || target.closest('a')) return;
    if (!selectable) return;
    onToggleSelect?.(e.shiftKey);
  };

  return (
    <div
      onClick={handleCardClick}
      className={`p-3 cursor-pointer transition-colors ${
        isSelected ? 'bg-accent-500/10' : 'hover:bg-surface-800/30'
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Selection indicator */}
        {selectable && (
          <div className={`mt-1 transition-opacity ${isSelected || hasSelection ? 'opacity-100' : 'opacity-40'}`}>
            <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
              isSelected ? 'bg-accent-500 border-accent-500' : 'border-surface-500'
            }`}>
              {isSelected && <Check className="w-3 h-3 text-white" />}
            </div>
          </div>
        )}

        {/* Poster */}
        {item.posterUrl ? (
          <img src={item.posterUrl} alt="" className="w-10 h-14 object-cover rounded flex-shrink-0" />
        ) : (
          <div className="w-10 h-14 bg-surface-800 rounded flex items-center justify-center flex-shrink-0">
            <TypeIcon className="w-5 h-5 text-surface-600" />
          </div>
        )}

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <Link
              to={`/library/${item.id}`}
              className="font-medium text-surface-50 text-sm truncate block hover:text-accent-text-hover transition-colors"
              onClick={(e) => e.stopPropagation()}
            >
              {item.title}
            </Link>
            <button
              data-menu-trigger
              onClick={(e) => { e.stopPropagation(); onMenuToggle(); }}
              className="p-1.5 rounded hover:bg-surface-700 transition-colors flex-shrink-0"
            >
              <MoreHorizontal className="w-4 h-4 text-surface-400" />
            </button>
          </div>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <Badge variant={item.type}>{item.type === 'movie' ? t('mediaType.movie', 'Movie') : t('mediaType.tvShow', 'TV Show')}</Badge>
            <span className="text-xs text-surface-400">{formatBytes(item.size)}</span>
            {item.year && <span className="text-xs text-surface-500">{item.year}</span>}
            {item.isProtected && <Shield className="w-3 h-3 text-accent-text" />}
          </div>
          <div className="flex items-center gap-2 mt-1 text-xs text-surface-400">
            {item.watched ? (
              <>
                <Eye className="w-3.5 h-3.5 text-emerald-text" />
                <span>{item.lastWatched ? formatDate(item.lastWatched) : t('table.watched', 'Watched')}</span>
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5 text-surface-500" />
                <span className="text-surface-500">{t('card.neverWatched', 'Never watched')}</span>
              </>
            )}
            <span className="ml-auto">
              {item.status === 'queued' ? (
                <Badge variant="danger">{t('status.queued', 'Queued')}</Badge>
              ) : item.status === 'protected' ? (
                <Badge variant="accent">{t('status.protected', 'Protected')}</Badge>
              ) : item.status === 'deleted' ? (
                <Badge variant="default">{t('status.deleted', 'Deleted')}</Badge>
              ) : item.inProgressProtected && !item.isProtected ? (
                <InProgressBadge />
              ) : (
                <Badge variant="success">{t('status.active', 'Active')}</Badge>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Mobile menu */}
      {isMenuOpen && (
        <div data-menu-content className="mt-2 ml-8 bg-surface-800 border border-surface-700 rounded-lg shadow-xl py-1">
          {!item.isProtected && item.status !== 'queued' && (
            <button
              onClick={() => { onMenuClose(); setShowDeletionModal(true); }}
              className="w-full px-3 py-2.5 text-left text-sm text-surface-200 hover:bg-surface-700 flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4 text-ruby-text" />
              {t('menu.markForDeletion', 'Mark for Deletion')}
            </button>
          )}
          <button
            onClick={() => {
              const mutation = item.isProtected ? unprotectMutation : protectMutation;
              mutation.mutate(item.id, { onSuccess: () => { onMenuClose(); onRefetch(); } });
            }}
            className="w-full px-3 py-2.5 text-left text-sm text-surface-200 hover:bg-surface-700 flex items-center gap-2"
          >
            <Shield className="w-4 h-4 text-accent-text" />
            {item.isProtected ? t('menu.removeProtection', 'Remove Protection') : t('menu.protect', 'Protect')}
          </button>
          {item.status === 'queued' && (
            <>
              <button
                onClick={queued.removeFromQueue}
                disabled={queued.isRemoving}
                className="w-full px-3 py-2.5 text-left text-sm text-surface-200 hover:bg-surface-700 flex items-center gap-2 disabled:opacity-50"
              >
                <Undo2 className="w-4 h-4 text-surface-400" />
                {t('menu.removeFromQueue', 'Remove from Queue')}
              </button>
              <button
                onClick={queued.deleteNow}
                disabled={!hasArrService}
                className="w-full px-3 py-2.5 text-left text-sm text-ruby-text hover:bg-surface-700 flex items-center gap-2 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {t('menu.deleteNow', 'Delete Now')}
              </button>
            </>
          )}
        </div>
      )}
      {queued.modal}

      <DeletionOptionsModal
        isOpen={showDeletionModal}
        onClose={() => setShowDeletionModal(false)}
        onConfirm={(options) => {
          deleteMutation.mutate({ id: item.id, options: { gracePeriodDays: options.gracePeriodDays, deletionAction: options.deletionAction, resetOverseerr: options.resetOverseerr } }, {
            onSuccess: () => { setShowDeletionModal(false); onRefetch(); },
          });
        }}
        item={item}
        isLoading={deleteMutation.isPending}
        showOverseerr={hasOverseerr}
        hasArrService={hasArrService}
      />
    </div>
  );
}

// Helper to build external links based on available IDs and settings
interface ExternalLink {
  name: string;
  url: string;
}

function buildExternalLinks(item: MediaItem, settings?: Settings | null): ExternalLink[] {
  const links: ExternalLink[] = [];

  if (!settings?.services) return links;

  const services = settings.services;

  // Plex link
  if (services.plex?.url && item.plexId) {
    // Plex web URL format: /web/index.html#!/server/{machineId}/details?key=%2Flibrary%2Fmetadata%2F{id}
    // Simplified: just link to the media key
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
