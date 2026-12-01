import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertCircle, ChevronDown, Clock, Eye, Film, Plus, Shield, Tv, X } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { Collapse } from '@/components/common/Collapse';
import { Dropdown } from '@/components/common/dropdown';
import { Card } from '@/components/common/Card';
import { Input } from '@/components/common/Input';
import { SegmentedControl } from '@/components/Settings/components/SegmentedControl';
import { rulesApi, usersApi } from '@/services/api';
import { cn, formatBytes, formatRelativeTime } from '@/lib/utils';
import { libraryItemPath } from '@/lib/links';
import type { ConditionNode, EpisodeRuleOptions, EpisodeRulePreview } from '@/types';
import { stripUiIds } from './treeOps';
import { episodeOptionsValid } from '@/lib/episodeRules';

/**
 * Settings for a rule that queues a show's watched episodes: whose plays
 * count, how long to wait after the last play, and whether to wait for whole
 * seasons.
 */
export function EpisodeOptionsEditor({
  value,
  onChange,
}: {
  value: EpisodeRuleOptions;
  onChange: (value: EpisodeRuleOptions) => void;
}) {
  const { t } = useTranslation('rules');
  const [newName, setNewName] = useState('');
  const { data: users = [] } = useQuery({
    queryKey: ['plexUsers'],
    queryFn: usersApi.list,
    staleTime: 5 * 60 * 1000,
  });

  const selected = new Set(value.users.map((u) => u.toLowerCase()));
  const toggleUser = (name: string) => {
    const users = selected.has(name.toLowerCase())
      ? value.users.filter((u) => u.toLowerCase() !== name.toLowerCase())
      : [...value.users, name];
    onChange({ ...value, users });
  };
  const addName = () => {
    const name = newName.trim();
    if (name && !selected.has(name.toLowerCase())) onChange({ ...value, users: [...value.users, name] });
    setNewName('');
  };
  const reduce = useReducedMotion();

  return (
    <div className="space-y-5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
      <div>
        <label className="block text-sm font-medium text-surface-200 mb-1">
          {t('episodes.watchedByLabel', 'Watched by')}
        </label>
        <SegmentedControl
          value={value.watchedBy}
          options={[
            { value: 'anyone' as const, label: t('episodes.anyone', 'Anyone') },
            { value: 'all' as const, label: t('episodes.everyoneNamed', 'Everyone I pick') },
          ]}
          onChange={(watchedBy) => onChange({ ...value, watchedBy })}
          ariaLabel={t('episodes.watchedByLabel', 'Watched by')}
        />
        <Collapse open={value.watchedBy === 'all'}>
          <div className="pt-3 pb-1">
            <p className="text-xs text-surface-500 mb-2">
              {t('episodes.everyoneHint', 'An episode waits until every person picked here has finished it.')}
            </p>
            {value.users.length > 0 && (
              <ul className="flex flex-wrap gap-2 mb-2" aria-label={t('episodes.people', 'People')}>
                {value.users.map((name) => (
                  <motion.li
                    key={name.toLowerCase()}
                    layout={!reduce}
                    initial={reduce ? false : { opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.15 }}
                    className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full text-xs border bg-emerald-500/20 text-emerald-text border-emerald-500/30"
                  >
                    {name}
                    <button
                      type="button"
                      onClick={() => toggleUser(name)}
                      aria-label={t('episodes.removePerson', 'Remove {{name}}', { name })}
                      className="p-0.5 rounded-full hover:bg-emerald-500/20"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </motion.li>
                ))}
              </ul>
            )}
            {users.length > 0 ? (
              // Searchable, so it stays usable with hundreds of people.
              <Dropdown<string>
                value={null}
                options={users
                  .filter((u) => !selected.has(u.username.toLowerCase()))
                  .map((u) => ({ value: u.username, label: u.username, badge: u.isOwner ? t('episodes.owner', 'Owner') : undefined }))}
                onChange={(name) => toggleUser(name)}
                placeholder={
                  value.users.length === 0
                    ? t('episodes.pickPeople', 'Choose people…')
                    : t('episodes.addPerson', 'Add another person…')
                }
                searchable
                searchPlaceholder={t('episodes.searchPeople', 'Search people')}
                emptyText={t('episodes.noMorePeople', 'Everyone is already picked')}
                ariaLabel={t('episodes.people', 'People')}
                error={value.users.length === 0 ? t('episodes.pickSomeone', 'Pick at least one person.') : undefined}
                className="w-full sm:w-72"
              />
            ) : (
              // No synced users to choose from: type names instead.
              <div className="flex items-center gap-1">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addName();
                    }
                  }}
                  placeholder={t('episodes.addName', 'Add a name')}
                  aria-label={t('episodes.addName', 'Add a name')}
                  className="w-40 px-3 py-1.5 rounded-lg text-sm bg-surface-800 border border-surface-700 text-surface-200 placeholder:text-surface-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
                />
                <button
                  type="button"
                  onClick={addName}
                  aria-label={t('episodes.addName', 'Add a name')}
                  className="p-1.5 rounded-lg text-surface-400 hover:text-surface-100"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}
            {users.length === 0 && value.users.length === 0 && (
              <p className="text-xs text-ruby-text mt-2">
                {t('episodes.pickSomeone', 'Pick at least one person.')}
              </p>
            )}
          </div>
        </Collapse>
      </div>

      <div>
        <label className="block text-sm font-medium text-surface-200 mb-1" htmlFor="episode-rule-days">
          {t('episodes.waitLabel', 'Wait after the last play')}
        </label>
        <div className="flex items-center gap-3">
          <Input
            id="episode-rule-days"
            type="number"
            min={0}
            max={3650}
            value={value.daysSinceWatched}
            onChange={(e) => onChange({ ...value, daysSinceWatched: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            className="w-24"
          />
          <span className="text-surface-400 text-sm">{t('episodes.days', 'days')}</span>
        </div>
        <p className="text-xs text-surface-500 mt-1">
          {t(
            'episodes.waitHint',
            'Counted from the last time anyone played the episode, so a rewatch starts the wait again.'
          )}
        </p>
      </div>

      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={value.wholeSeasons}
          onChange={(e) => onChange({ ...value, wholeSeasons: e.target.checked })}
          className="mt-0.5 w-4 h-4 rounded border-surface-600 bg-surface-700 text-accent-500 focus:ring-accent-500"
        />
        <span>
          <span className="block text-sm font-medium text-surface-100">
            {t('episodes.wholeSeasons', 'Whole seasons only')}
          </span>
          <span className="block text-xs text-surface-500 mt-0.5">
            {t('episodes.wholeSeasonsHint', 'Wait until every episode of a season qualifies, then queue the season.')}
          </span>
        </span>
      </label>
    </div>
  );
}

const DEBOUNCE_MS = 400;

/**
 * What an episode rule would queue right now, show by show. Looks each
 * candidate show up in Sonarr, so it is debounced and can take a moment.
 */
export function EpisodePreview({
  root,
  libraryKeys,
  options,
  deletionAction,
}: {
  root: ConditionNode;
  libraryKeys: string[];
  options: EpisodeRuleOptions;
  deletionAction: string;
}) {
  const { t } = useTranslation('rules');
  const [preview, setPreview] = useState<EpisodeRulePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [openShow, setOpenShow] = useState<number | null>(null);
  const reduce = useReducedMotion();
  const generation = useRef(0);
  const valid = episodeOptionsValid(options);
  const key = JSON.stringify([stripUiIds(root), libraryKeys, options, deletionAction]);

  useEffect(() => {
    if (!valid) return;
    const handle = setTimeout(() => {
      const mine = ++generation.current;
      setPending(true);
      setError(null);
      rulesApi
        .previewEpisodes({
          root: stripUiIds(root),
          ...(libraryKeys.length > 0 ? { libraryKeys } : {}),
          episodeOptions: options,
          deletionAction,
        })
        .then((data) => {
          if (mine !== generation.current) return;
          setPreview(data);
          setPending(false);
        })
        .catch((err: Error) => {
          if (mine !== generation.current) return;
          setError(err.message);
          setPending(false);
        });
    }, DEBOUNCE_MS);
    return () => clearTimeout(handle);
    // `key` captures every input; the objects themselves change identity on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, valid]);

  return (
    <Card className="p-5 bg-surface-800/50 h-full flex flex-col backdrop-blur-none">
      <h4 className="text-sm font-medium text-surface-300 mb-4 flex items-center gap-2">
        <Eye className="w-4 h-4" />
        {t('preview.title', 'Live Preview')}
      </h4>
      {!valid ? (
        <p className="text-sm text-surface-500 text-center py-8">{t('episodes.pickSomeone', 'Pick at least one person.')}</p>
      ) : error ? (
        <div className="text-center py-6 text-ruby-text">
          <AlertCircle className="w-6 h-6 mx-auto mb-2" />
          <p className="text-sm font-medium">{t('preview.failed', 'Preview failed')}</p>
          <p className="text-xs text-surface-400 mt-1">{error}</p>
        </div>
      ) : !preview ? (
        <div className="space-y-3">
          <div className="h-20 bg-surface-700 rounded animate-pulse" />
          <div className="h-32 bg-surface-700 rounded animate-pulse" />
        </div>
      ) : (
        <div className={cn('flex flex-col flex-1 min-h-0 gap-4 transition-opacity', pending && 'opacity-50')} aria-busy={pending}>
          <div className="text-center py-4 bg-surface-700/60 rounded-lg shrink-0">
            <div className="text-3xl font-bold text-surface-50 tabular-nums">{preview.episodesMatched}</div>
            <div className="text-sm text-surface-400">
              {t('episodes.previewLabel', '{{episodes}} in {{shows}}', {
                episodes: t('episodes.episodeWord', 'episodes', { count: preview.episodesMatched }),
                shows: t('episodes.showSummaryShows', '{{count}} shows', { count: preview.showsMatched }),
              })}
            </div>
            <div className="text-lg font-medium text-emerald-text mt-1">
              {t('preview.reclaimableSuffix', '{{size}} reclaimable', {
                size: formatBytes(preview.storageFreedGB * 1024 ** 3),
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-surface-400 shrink-0">
            {preview.alreadyQueued > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {t('episodes.alreadyQueued', '{{count}} already queued', { count: preview.alreadyQueued })}
              </span>
            )}
            {preview.showsProtected > 0 && (
              <span className="inline-flex items-center gap-1">
                <Shield className="w-3.5 h-3.5" />
                {t('episodes.showsProtected', '{{count}} protected shows skipped', { count: preview.showsProtected })}
              </span>
            )}
            {preview.showsUnavailable > 0 && (
              <span className="inline-flex items-center gap-1 text-accent-text">
                <AlertCircle className="w-3.5 h-3.5" />
                {t('episodes.showsUnavailable', '{{count}} shows not found in Sonarr', { count: preview.showsUnavailable })}
              </span>
            )}
          </div>

          {preview.noWatchHistory && (
            <p className="flex items-start gap-2 text-xs text-accent-text">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              {t(
                'episodes.noWatchHistory',
                'No watch history has been collected yet, so no episode can match. Episode rules use the history from your media server or Tracearr; pick one in Settings and run a sync.'
              )}
            </p>
          )}
          {preview.truncated && (
            <p className="text-xs text-surface-500">
              {t('episodes.truncated', 'Showing the first 100 shows checked. Running the rule checks them all.')}
            </p>
          )}

          {preview.shows.length === 0 ? (
            <p className="text-sm text-surface-500 text-center py-6">
              {t('episodes.noneYet', 'No watched episodes match yet.')}
            </p>
          ) : (
            <div className="space-y-2 overflow-y-auto flex-1 min-h-0">
              {preview.shows.map((show) => {
                const open = openShow === show.id;
                return (
                  <div key={show.id} className="rounded bg-surface-700/50">
                    <button
                      type="button"
                      onClick={() => setOpenShow(open ? null : show.id)}
                      aria-expanded={open}
                      className="w-full flex items-center gap-2 p-2 text-left text-sm hover:bg-surface-700 rounded transition-colors"
                    >
                      {show.posterUrl ? (
                        <img src={show.posterUrl} alt="" className="w-8 h-11 rounded object-cover flex-shrink-0" />
                      ) : (
                        <div className="w-8 h-11 bg-surface-600 rounded flex items-center justify-center flex-shrink-0">
                          <Tv className="w-4 h-4 text-surface-400" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-surface-200 truncate">{show.title}</p>
                        <p className="text-xs text-surface-500">
                          {t('episodes.showSummary', '{{count}} episodes', { count: show.episodes.length })} ·{' '}
                          {formatBytes(show.size)}
                        </p>
                      </div>
                      <ChevronDown
                        aria-hidden
                        className={cn(
                          'w-4 h-4 text-surface-500 flex-shrink-0 transition-transform duration-200',
                          open && 'rotate-180'
                        )}
                      />
                    </button>
                    <Collapse open={open}>
                      <div className="px-2 pb-2">
                        <ul className="space-y-1">
                          {show.episodes.map((ep, i) => (
                            <motion.li
                              key={ep.code}
                              initial={reduce ? false : { opacity: 0, x: -8 }}
                              animate={{ opacity: 1, x: 0 }}
                              // A short stagger, capped so long lists don't trickle in.
                              transition={{ duration: 0.18, delay: Math.min(i, 8) * 0.025 }}
                              className="flex items-baseline gap-2 text-xs text-surface-400"
                            >
                              <span className="text-2xs text-surface-500 tabular-nums w-12 flex-shrink-0">{ep.code}</span>
                              <span className="text-surface-300 truncate flex-1">{ep.title}</span>
                              {ep.alreadyQueued ? (
                                <span className="text-accent-text flex-shrink-0">{t('episodes.queued', 'queued')}</span>
                              ) : (
                                ep.lastPlayed && (
                                  <span className="text-surface-500 flex-shrink-0" title={ep.watchedBy.join(', ')}>
                                    {formatRelativeTime(ep.lastPlayed)}
                                  </span>
                                )
                              )}
                            </motion.li>
                          ))}
                        </ul>
                        <Link
                          to={libraryItemPath(show.id) ?? ''}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1 text-xs text-accent-text hover:underline"
                        >
                          <Film className="w-3 h-3" />
                          {t('preview.openItem', 'Open in a new tab')}
                        </Link>
                      </div>
                    </Collapse>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** Small badge-like note for rule cards. */
export function EpisodeRuleSummary({ options }: { options: EpisodeRuleOptions }) {
  const { t } = useTranslation('rules');
  const who =
    options.watchedBy === 'anyone'
      ? t('episodes.summaryAnyone', 'anyone')
      : options.users.join(', ');
  return (
    <span className="inline-flex items-center gap-1 text-xs text-emerald-text">
      <Eye className="w-3.5 h-3.5" />
      {t('episodes.summary', 'Watched episodes: {{days}} days after {{who}} watched', {
        days: options.daysSinceWatched,
        who,
      })}
      {options.wholeSeasons && ` · ${t('episodes.summarySeasons', 'whole seasons')}`}
    </span>
  );
}

