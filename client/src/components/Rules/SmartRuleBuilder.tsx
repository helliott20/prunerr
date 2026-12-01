import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Download,
  Eye,
  HardDrive,
  Clock,
  Film,
  Tv,
  Monitor,
  Sparkles,
  ChevronRight,
  AlertCircle,
  Wand2,
  Zap,
  Plus,
  Trash2,
  X,
  ListVideo,
} from 'lucide-react';
import { rulesApi, libraryApi, RuleSuggestion } from '@/services/api';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Badge } from '@/components/common/Badge';
import type {
  Rule,
  RuleType,
  DeletionAction,
  ConditionNode,
  ConditionGroupNode,
  ConditionLeaf,
  RuleConditionsV2,
  EpisodeRuleOptions,
} from '@/types';
import { deletionActionDescription, deletionActionOptions } from '@/lib/deletionActions';
import { Dropdown } from '@/components/common/dropdown';
import { AnimatedSwap, Collapse } from '@/components/common/Collapse';
import { AnimatePresence, motion } from 'framer-motion';
import { ConditionEditor, SingleConditionEditor } from './ConditionEditor';
import {
  SENTENCE_CONDITIONS,
  SENTENCE_SUBJECTS,
  isOtherCondition,
  otherCondition,
  sentenceToTree,
  treeToSentence,
  type ActiveSentenceCondition,
  type EasySetupBlocker,
  type SentenceLogic,
} from './easySetup';
import { SegmentedControl } from '@/components/Settings/components/SegmentedControl';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { LivePreview } from './LivePreview';
import { EpisodeOptionsEditor, EpisodePreview } from './EpisodeRuleSection';
import { DEFAULT_EPISODE_OPTIONS, episodeOptionsValid } from '@/lib/episodeRules';
import { MobilePreviewSheet } from './MobilePreviewSheet';
import {
  emptyRoot,
  ensureUiIds,
  stripUiIds,
  depthOf,
  MAX_DEPTH,
  appendChild,
  updateNode,
  removeNode,
  buildDefaultLeaf,
} from './treeOps';

const iconMap: Record<string, React.ElementType> = {
  download: Download,
  eye: Eye,
  'hard-drive': HardDrive,
  clock: Clock,
  film: Film,
  tv: Tv,
  monitor: Monitor,
};

type BuilderMode = 'templates' | 'easy' | 'custom';

/**
 * Only included movie/show libraries are valid rule targets: excluded
 * libraries are never scanned (their items are purged), so offering them
 * would create rules that silently match nothing. When the rule is movie-
 * or show-only, further narrow to matching library types.
 */
function isSelectableLibrary(
  lib: { key: string; title: string; type: string; excluded: boolean },
  mediaType: 'all' | 'movie' | 'show'
): boolean {
  if (lib.excluded) return false;
  if (lib.type !== 'movie' && lib.type !== 'show') return false;
  if (mediaType === 'movie') return lib.type === 'movie';
  if (mediaType === 'show') return lib.type === 'show';
  return true;
}

interface SmartRuleBuilderProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (rule: Partial<Rule>) => void;
  editingRule?: Rule | null;
  isLoading?: boolean;
}

/**
 * Derive a rule-type tag from the fields used in the tree. Purely cosmetic —
 * the server engine no longer cares, but CreateRuleSchema still requires it.
 */
function deriveRuleType(root: ConditionNode): RuleType {
  const fields = new Set<string>();
  const walk = (n: ConditionNode) => {
    if (n.kind === 'condition') fields.add(n.field);
    else n.children.forEach(walk);
  };
  walk(root);
  if ([...fields].some((f) => f.includes('watch') || f === 'play_count')) return 'watch_status';
  if ([...fields].some((f) => f.includes('added') || f.includes('year'))) return 'age';
  if ([...fields].some((f) => f.includes('size'))) return 'size';
  if ([...fields].some((f) => f.includes('resolution') || f.includes('codec') || f === 'bitrate' || f === 'hdr')) return 'quality';
  return 'custom';
}

/**
 * Load an existing rule's condition tree. Accepts either the v2 tree
 * (server's canonical shape) or a legacy flat array, which we wrap into a
 * depth-1 AND group.
 */
function rootFromRule(rule: Rule): ConditionNode {
  // Prefer server-provided v2 tree
  if (rule.conditionsV2?.root) return rule.conditionsV2.root;
  const raw = rule.conditions;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'root' in raw) {
    return (raw as RuleConditionsV2).root;
  }
  // Legacy: flat array → wrap in AND group
  if (Array.isArray(raw)) {
    const children: ConditionLeaf[] = raw.map((c) => ({
      kind: 'condition',
      field: c.field || c.type || 'days_since_watched',
      operator: c.operator || 'greater_than',
      value: c.value,
      ...(c.params ? { params: c.params } : {}),
    }));
    return { kind: 'group', logic: 'AND', children };
  }
  return emptyRoot();
}

export function SmartRuleBuilder({
  isOpen,
  onClose,
  onSave,
  editingRule,
  isLoading = false,
}: SmartRuleBuilderProps) {
  const { t } = useTranslation('rules');
  const isDesktop = useIsDesktop();
  const [mode, setMode] = useState<BuilderMode>('templates');
  const [selectedTemplate, setSelectedTemplate] = useState<RuleSuggestion | null>(null);

  const [ruleName, setRuleName] = useState('');
  const [priority, setPriority] = useState(0);
  const [mediaType, setMediaType] = useState<'all' | 'movie' | 'show'>('all');
  const [libraryKeys, setLibraryKeys] = useState<string[]>([]);
  const [root, setRoot] = useState<ConditionGroupNode>(emptyRoot());
  const [gracePeriod, setGracePeriod] = useState(7);
  const [deletionAction, setDeletionAction] = useState<DeletionAction>('unmonitor_and_delete');
  const [resetOverseerr, setResetOverseerr] = useState(false);
  // TV rules can queue a show's watched episodes instead of the whole show.
  const [removeTarget, setRemoveTarget] = useState<'items' | 'episodes'>('items');
  const [episodeOptions, setEpisodeOptions] = useState<EpisodeRuleOptions>(DEFAULT_EPISODE_OPTIONS);
  const episodeMode = mediaType === 'show' && removeTarget === 'episodes';

  // Easy Setup state
  const [easySubject, setEasySubject] = useState<'all' | 'movie' | 'show'>('all');
  const [easyConditions, setEasyConditions] = useState<ActiveSentenceCondition[]>([]);
  const [easyLogic, setEasyLogic] = useState<SentenceLogic>('AND');
  const [easyRuleName, setEasyRuleName] = useState('');
  const [easyGracePeriod, setEasyGracePeriod] = useState(7);
  const [easyDeletionAction, setEasyDeletionAction] = useState<DeletionAction>('unmonitor_and_delete');
  const [easyResetOverseerr, setEasyResetOverseerr] = useState(false);

  // Derived tree for Easy Setup preview
  const easyRoot: ConditionGroupNode =
    easyConditions.length > 0
      ? sentenceToTree(easyConditions, easyLogic)
      : emptyRoot();

  // Localised display strings keyed by the stable ids/values used for logic.
  const subjectLabels: Record<string, string> = {
    all: t('easy.subject.all', 'movies and shows'),
    movie: t('easy.subject.movie', 'movies'),
    show: t('easy.subject.show', 'TV shows'),
  };
  const conditionLabels: Record<string, string> = {
    never_watched: t('easy.cond.neverWatched', 'have never been watched'),
    watched_once: t('easy.cond.watchedOnce', 'have been watched exactly once'),
    watched_few_times: t('easy.cond.watchedFewTimes', 'have been watched fewer than'),
    not_watched_recently: t('easy.cond.notWatchedRecently', "haven't been watched in"),
    added_long_ago: t('easy.cond.addedLongAgo', 'were added more than'),
    large_files: t('easy.cond.largeFiles', 'are larger than'),
    small_files: t('easy.cond.smallFiles', 'are smaller than'),
    low_resolution: t('easy.cond.lowResolution', 'have a resolution lower than'),
    old_codec: t('easy.cond.oldCodec', 'use codec'),
    released_before: t('easy.cond.releasedBefore', 'were released before'),
    no_watchers: t('easy.cond.noWatchers', 'have been watched by fewer than'),
  };
  // Only word suffixes are localised; unit abbreviations (GB, p) fall through
  // to the raw def.inputSuffix and are never translated.
  const conditionSuffixes: Record<string, string> = {
    watched_few_times: t('easy.suffix.times', 'times'),
    not_watched_recently: t('easy.suffix.days', 'days'),
    added_long_ago: t('easy.suffix.daysAgo', 'days ago'),
    no_watchers: t('easy.suffix.users', 'users'),
  };

  const { data: suggestionsData, isLoading: suggestionsLoading } = useQuery({
    queryKey: ['ruleSuggestions'],
    queryFn: rulesApi.getSuggestions,
    enabled: isOpen,
  });

  // Plex libraries for per-library rule targeting. Fails quietly (empty list)
  // when Plex isn't configured — the selector simply doesn't render.
  const { data: plexLibraries } = useQuery({
    queryKey: ['plexLibraries'],
    queryFn: libraryApi.getPlexLibraries,
    enabled: isOpen,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  // Both tabs share the library choice; it follows the media type of the tab
  // in use.
  const activeMediaType = mode === 'easy' ? easySubject : mediaType;
  const selectableLibraries = (plexLibraries ?? []).filter((lib) =>
    isSelectableLibrary(lib, activeMediaType)
  );

  const toggleLibraryKey = (key: string) => {
    setLibraryKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  // Drop selected libraries that are no longer selectable — after a media-type
  // change (e.g. a show library was picked, then the rule narrowed to Movies)
  // or after a library got excluded in settings.
  useEffect(() => {
    if (!plexLibraries) return;
    const valid = new Set(
      plexLibraries.filter((lib) => isSelectableLibrary(lib, activeMediaType)).map((lib) => lib.key)
    );
    setLibraryKeys((prev) => {
      const next = prev.filter((k) => valid.has(k));
      return next.length === prev.length ? prev : next;
    });
  }, [activeMediaType, plexLibraries]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      // A dropdown inside handles its own Escape and marks it handled.
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', handleEscape);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  // Reset on open / editing changes
  useEffect(() => {
    if (!isOpen) return;
    if (editingRule) {
      setMode('custom');
      setRuleName(editingRule.name);
      setPriority(editingRule.priority ?? 0);
      const mt =
        editingRule.mediaType === 'tv' ? 'show' : (editingRule.mediaType || 'all');
      setMediaType(mt as 'all' | 'movie' | 'show');
      setLibraryKeys(editingRule.libraryKeys ?? []);
      const loaded = rootFromRule(editingRule);
      const wrapped =
        loaded.kind === 'group' ? loaded : { kind: 'group' as const, logic: 'AND' as const, children: [loaded] };
      setRoot(ensureUiIds(wrapped) as ConditionGroupNode);
      setGracePeriod(editingRule.gracePeriodDays || 7);
      setDeletionAction((editingRule.deletionAction as DeletionAction) || 'unmonitor_and_delete');
      setResetOverseerr(editingRule.resetOverseerr || false);
      setRemoveTarget(editingRule.episodeOptions ? 'episodes' : 'items');
      setEpisodeOptions(editingRule.episodeOptions ?? DEFAULT_EPISODE_OPTIONS);
    } else {
      setMode('templates');
      setSelectedTemplate(null);
      setRuleName('');
      setPriority(0);
      setMediaType('all');
      setLibraryKeys([]);
      setRoot(emptyRoot());
      setGracePeriod(7);
      setDeletionAction('unmonitor_and_delete');
      setResetOverseerr(false);
      setRemoveTarget('items');
      setEpisodeOptions(DEFAULT_EPISODE_OPTIONS);
      // Reset easy setup
      setEasySubject('all');
      setEasyConditions([]);
      setEasyLogic('AND');
      setEasyRuleName('');
      setEasyGracePeriod(7);
      setEasyDeletionAction('unmonitor_and_delete');
      setEasyResetOverseerr(false);
    }
  }, [isOpen, editingRule]);

  // When a template is selected, seed the builder with its flat conditions
  const handleSelectTemplate = (template: RuleSuggestion) => {
    setSelectedTemplate(template);
    setRuleName(template.name);
    setMediaType(template.mediaType === 'all' ? 'all' : (template.mediaType as 'movie' | 'show'));
    const leaves: ConditionLeaf[] = template.conditions.map((c) => ({
      kind: 'condition',
      field: c.field,
      operator: c.operator,
      value: c.value,
    }));
    setRoot({ kind: 'group', logic: 'AND', children: leaves });
    setMode('custom');
  };

  // Tree edit handlers (stable refs not required — inline is fine here)
  const onUpdate = (path: number[], updater: (n: ConditionNode) => ConditionNode) => {
    setRoot((prev) => {
      const next = updateNode(prev, path, updater);
      return next.kind === 'group' ? next : prev;
    });
  };
  const onAppend = (path: number[], child: ConditionNode) => {
    setRoot((prev) => {
      const next = appendChild(prev, path, child);
      return next.kind === 'group' ? next : prev;
    });
  };
  const onRemove = (path: number[]) => {
    setRoot((prev) => {
      const next = removeNode(prev, path);
      return next.kind === 'group' ? next : prev;
    });
  };

  /** Open the Custom Builder ready for an episode rule (the only place its settings live). */
  const startEpisodeRule = () => {
    const name = (mode === 'easy' ? easyRuleName : ruleName).trim();
    setRuleName(name || t('episodes.templateName', 'Clear watched episodes'));
    setSelectedTemplate(null);
    setMediaType('show');
    setRemoveTarget('episodes');
    setEpisodeOptions(DEFAULT_EPISODE_OPTIONS);
    setRoot({ kind: 'group', logic: 'AND', children: [] });
    if (deletionAction === 'full_removal') setDeletionAction('unmonitor_and_delete');
    setMode('custom');
  };

  const startBlank = () => {
    const firstField = 'days_since_watched';
    setRoot({ kind: 'group', logic: 'AND', children: [buildDefaultLeaf(firstField)] });
    setMode('custom');
  };

  /* ---- Easy Setup helpers ---- */

  const addEasyCondition = (defId: string) => {
    const def = SENTENCE_CONDITIONS.find((d) => d.id === defId);
    if (!def) return;
    // Don't add duplicates
    if (easyConditions.some((c) => c.defId === defId)) return;
    const value = def.hasInput ? (def.defaultValue ?? 0) : (def.value ?? 0);
    setEasyConditions((prev) => [...prev, { defId, value }]);
  };

  const removeEasyCondition = (defId: string) => {
    setEasyConditions((prev) => prev.filter((c) => c.defId !== defId));
  };

  const updateEasyConditionValue = (defId: string, newValue: number | string) => {
    setEasyConditions((prev) =>
      prev.map((c) => (c.defId === defId ? { ...c, value: newValue } : c))
    );
  };

  const addOtherEasyCondition = () => {
    setEasyConditions((prev) => [...prev, otherCondition(buildDefaultLeaf('title'))]);
  };

  const updateOtherEasyCondition = (defId: string, leaf: ConditionLeaf) => {
    setEasyConditions((prev) => prev.map((c) => (c.defId === defId ? { ...c, leaf } : c)));
  };

  const otherEasyConditions = easyConditions.filter(isOtherCondition);
  const joiner = easyLogic === 'OR' ? t('easy.or', 'or') : t('easy.and', 'and');
  const worded = easyConditions.filter((c) => !isOtherCondition(c));

  const availableEasyConditions = SENTENCE_CONDITIONS.filter(
    (def) => !easyConditions.some((c) => c.defId === def.id)
  );

  /* ---- Moving between Easy Setup and the Custom Builder ---- */

  // Whether the custom tree can be shown as an Easy Setup sentence. Only a
  // rule actually being built blocks the tab — an empty builder never does.
  const easyFromCustom = treeToSentence(root);
  // Easy Setup has no episode settings, so an episode rule stays in the Custom Builder.
  const easyBlockedByEpisodes = mode === 'custom' && episodeMode;
  const easyBlocked =
    easyBlockedByEpisodes || (mode === 'custom' && root.children.length > 0 && !easyFromCustom.ok);

  const episodeEasyBlockerText = t(
    'easy.blocked.episodes',
    'Easy Setup can’t show this rule: it removes watched episodes.'
  );

  const easyBlockerText = (blocker: EasySetupBlocker): string => {
    switch (blocker.kind) {
      case 'not':
        return t('easy.blocked.not', 'Easy Setup can’t show this rule: it uses Match NONE.');
      case 'nested':
        return t('easy.blocked.nested', 'Easy Setup can’t show this rule: it has a group of conditions.');
    }
  };

  /**
   * Switch tabs, carrying the rule across so Easy Setup and the Custom
   * Builder edit the same rule. Nothing is carried from an empty side, so
   * work done in the other tab isn't wiped by a stray click.
   */
  const switchMode = (next: BuilderMode) => {
    if (next === mode) return;
    if (next === 'easy' && mode === 'custom') {
      if (episodeMode) return;
      if (!easyFromCustom.ok && root.children.length > 0) return;
      if (easyFromCustom.ok && (root.children.length > 0 || easyConditions.length === 0)) {
        setEasyConditions(easyFromCustom.conditions);
        setEasyLogic(easyFromCustom.logic);
      }
      if (ruleName.trim()) setEasyRuleName(ruleName);
      setEasySubject(mediaType);
      setEasyGracePeriod(gracePeriod);
      setEasyDeletionAction(deletionAction);
      setEasyResetOverseerr(resetOverseerr);
    } else if (next === 'custom' && mode === 'easy') {
      if (easyConditions.length > 0 || root.children.length === 0) {
        setRoot(ensureUiIds(sentenceToTree(easyConditions, easyLogic)) as ConditionGroupNode);
      }
      if (easyRuleName.trim()) setRuleName(easyRuleName);
      setMediaType(easySubject);
      setGracePeriod(easyGracePeriod);
      setDeletionAction(easyDeletionAction);
      setResetOverseerr(easyResetOverseerr);
    }
    setMode(next);
  };

  /* ---- Save logic ---- */

  const hasConditions = root.children.length > 0;
  const hasEasyConditions = easyConditions.length > 0;

  const canSave =
    mode === 'easy'
      ? easyRuleName.trim().length > 0 && hasEasyConditions
      : ruleName.trim().length > 0 &&
        // An episode rule may leave the show conditions empty: it then covers every show.
        (episodeMode ? episodeOptionsValid(episodeOptions) : hasConditions);

  const handleSave = () => {
    if (mode === 'easy') {
      // Convert sentence conditions to v2 tree
      const tree = sentenceToTree(easyConditions, easyLogic);
      if (depthOf(tree) > MAX_DEPTH) {
        alert(t('alerts.treeTooDeep', 'Condition tree is too deep (max {{max}} levels of nesting). Please simplify.', { max: MAX_DEPTH }));
        return;
      }
      const cleanRoot = stripUiIds(tree);
      const finalMediaType: 'all' | 'movie' | 'tv' =
        easySubject === 'show' ? 'tv' : easySubject;
      onSave({
        name: easyRuleName.trim(),
        type: deriveRuleType(tree),
        action: 'delete',
        mediaType: finalMediaType,
        conditions: { version: 2, root: cleanRoot },
        gracePeriodDays: easyGracePeriod,
        deletionAction: easyDeletionAction,
        resetOverseerr: easyResetOverseerr,
        libraryKeys,
        episodeOptions: null,
        // Editing in Easy Setup must not reset what it doesn't show.
        priority,
        enabled: editingRule?.enabled ?? true,
      });
      return;
    }

    // Custom builder save
    if (depthOf(root) > MAX_DEPTH) {
      alert(
        t('alerts.treeTooDeep', 'Condition tree is too deep (max {{max}} levels of nesting). Please simplify.', { max: MAX_DEPTH })
      );
      return;
    }
    const cleanRoot = stripUiIds(root);
    const finalMediaType: 'all' | 'movie' | 'tv' =
      mediaType === 'show' ? 'tv' : mediaType;
    onSave({
      name: ruleName.trim(),
      type: deriveRuleType(root),
      action: 'delete',
      mediaType: finalMediaType,
      libraryKeys,
      conditions: { version: 2, root: cleanRoot },
      gracePeriodDays: gracePeriod,
      deletionAction: episodeMode && deletionAction === 'full_removal' ? 'unmonitor_and_delete' : deletionAction,
      resetOverseerr: episodeMode ? false : resetOverseerr,
      episodeOptions: episodeMode ? episodeOptions : null,
      priority,
      enabled: editingRule?.enabled ?? true,
    });
  };

  // Library targeting, in both tabs — only shown when Plex libraries are known.
  const libraryPicker = selectableLibraries.length > 0 && (
    <div>
      <label className="block text-sm font-medium text-surface-200 mb-1">
        {t('fields.libraries', 'Libraries')}
      </label>
      <p className="text-xs text-surface-500 mb-2">
        {t('fields.librariesHint', 'Limit this rule to specific Plex libraries. Leave "All Libraries" selected to apply it everywhere.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setLibraryKeys([])}
          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
            libraryKeys.length === 0
              ? 'bg-accent-500/20 text-surface-50 ring-1 ring-inset ring-accent-500/50'
              : 'bg-surface-800 border border-surface-700 text-surface-300 hover:bg-surface-700 hover:text-surface-100'
          }`}
        >
          {t('fields.allLibraries', 'All Libraries')}
        </button>
        {selectableLibraries.map((lib) => {
          const selected = libraryKeys.includes(lib.key);
          const LibIcon = lib.type === 'movie' ? Film : Tv;
          return (
            <button
              key={lib.key}
              type="button"
              onClick={() => toggleLibraryKey(lib.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                selected
                  ? 'bg-accent-500/20 text-surface-50 ring-1 ring-inset ring-accent-500/50'
                  : 'bg-surface-800 border border-surface-700 text-surface-300 hover:bg-surface-700 hover:text-surface-100'
              }`}
            >
              <LibIcon className="w-3.5 h-3.5" />
              {lib.title}
            </button>
          );
        })}
      </div>
    </div>
  );

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-surface-950/95 backdrop-blur-sm animate-fade-in">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-3 sm:py-4 border-b border-surface-700/50 bg-surface-900/95 backdrop-blur-xl shrink-0">
        {/* Mobile: compact close icon on the left so the action sits primarily at the bottom */}
        <button
          type="button"
          onClick={onClose}
          className="sm:hidden -ml-1 p-2 rounded-lg text-surface-400 hover:text-surface-50 hover:bg-surface-800/60 transition-colors"
          aria-label={t('builder.close', 'Close')}
        >
          <X className="w-5 h-5" />
        </button>
        <h2 className="text-base sm:text-lg font-display font-semibold text-surface-50 truncate flex-1 sm:flex-initial">
          {editingRule ? t('builder.editTitle', 'Edit Rule') : t('builder.createTitle', 'Create Rule')}
        </h2>
        <div className="flex items-center gap-2 sm:gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            className="hidden sm:inline-flex"
          >
            {t('builder.cancel', 'Cancel')}
          </Button>
          <Button type="button" onClick={handleSave} disabled={!canSave || isLoading}>
            <span className="hidden sm:inline">
              {isLoading ? t('builder.saving', 'Saving...') : editingRule ? t('builder.updateRule', 'Update Rule') : t('builder.createTitle', 'Create Rule')}
            </span>
            <span className="sm:hidden">
              {isLoading ? t('builder.savingShort', 'Saving…') : editingRule ? t('builder.update', 'Update') : t('builder.create', 'Create')}
            </span>
          </Button>
        </div>
      </div>

      {/* Main content */}
      <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden">
        {/* Builder area — scrollable. Extra bottom padding on mobile to keep
            the last form fields clear of the floating preview chip. */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-24 lg:pb-6 min-w-0">
          {/* Mode Tabs. Editing skips Templates: those start a new rule. */}
          <div className={`flex gap-2 overflow-x-auto no-scrollbar ${easyBlocked ? 'mb-2' : 'mb-6'}`}>
            {!editingRule && (
              <button
                type="button"
                onClick={() => switchMode('templates')}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 ${
                  mode === 'templates'
                    ? 'bg-accent-500/20 text-surface-50 ring-1 ring-inset ring-accent-500/50'
                    : 'bg-surface-700 text-surface-300 hover:bg-surface-600'
                }`}
              >
                <Sparkles className="w-4 h-4 inline mr-2" />
                {t('tabs.templates', 'Templates')}
              </button>
            )}
            <button
              type="button"
              onClick={() => switchMode('easy')}
              disabled={easyBlocked}
              title={
                easyBlockedByEpisodes
                  ? episodeEasyBlockerText
                  : !easyFromCustom.ok && mode === 'custom'
                    ? easyBlockerText(easyFromCustom.blocker)
                    : undefined
              }
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                mode === 'easy'
                  ? 'bg-accent-500/20 text-surface-50 ring-1 ring-inset ring-accent-500/50'
                  : 'bg-surface-700 text-surface-300 hover:bg-surface-600 disabled:hover:bg-surface-700'
              }`}
            >
              <Zap className="w-4 h-4 inline mr-2" />
              {t('tabs.easy', 'Easy Setup')}
            </button>
            <button
              type="button"
              onClick={() => switchMode('custom')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 ${
                mode === 'custom'
                  ? 'bg-accent-500/20 text-surface-50 ring-1 ring-inset ring-accent-500/50'
                  : 'bg-surface-700 text-surface-300 hover:bg-surface-600'
              }`}
            >
              <Wand2 className="w-4 h-4 inline mr-2" />
              {t('tabs.custom', 'Custom Builder')}
            </button>
          </div>
          {easyBlockedByEpisodes ? (
            <p className="text-xs text-surface-500 mb-6">{episodeEasyBlockerText}</p>
          ) : (
            easyBlocked &&
            !easyFromCustom.ok && (
              <p className="text-xs text-surface-500 mb-6">{easyBlockerText(easyFromCustom.blocker)}</p>
            )
          )}

          {/* Templates Mode */}
          {mode === 'templates' && (
            <div className="space-y-4">
              <p className="text-surface-400 text-sm">
                {t('templates.intro', 'Choose a template based on your library. These are personalized suggestions.')}
              </p>

              {/* Always offered: it doesn't depend on library suggestions. */}
              <button
                type="button"
                onClick={startEpisodeRule}
                className="w-full text-left p-4 rounded-lg border-2 border-cyan-500/30 bg-cyan-500/5 hover:border-cyan-500/60 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-cyan-500/15">
                    <ListVideo className="w-5 h-5 text-cyan-text" />
                  </div>
                  <div className="flex-1">
                    <h4 className="font-medium text-surface-50">{t('episodes.templateName', 'Clear watched episodes')}</h4>
                    <p className="text-sm text-surface-400 mt-1">
                      {t(
                        'episodes.templateDescription',
                        'Remove episodes once they have been watched, and keep the rest of the show. Works while people are still part-way through.'
                      )}
                    </p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-surface-500 self-center" />
                </div>
              </button>

              {suggestionsLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-32 bg-surface-800 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : suggestionsData?.suggestions?.length === 0 ? (
                <Card className="p-8 text-center">
                  <AlertCircle className="w-12 h-12 mx-auto text-surface-500 mb-4" />
                  <p className="text-surface-400">
                    {t('templates.noneAvailable', 'No suggestions available yet. Scan your library first to get personalized recommendations, or start a blank rule.')}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="mt-4"
                    onClick={startBlank}
                  >
                    {t('templates.startBlank', 'Start a blank rule')}
                  </Button>
                </Card>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {suggestionsData?.suggestions.map((suggestion) => {
                      const Icon = iconMap[suggestion.icon] || Clock;
                      const isSelected = selectedTemplate?.id === suggestion.id;

                      return (
                        <button
                          key={suggestion.id}
                          type="button"
                          onClick={() => handleSelectTemplate(suggestion)}
                          className={`text-left p-4 rounded-lg border-2 transition-all ${
                            isSelected
                              ? 'border-accent-500 bg-accent-500/10'
                              : 'border-surface-700 bg-surface-800 hover:border-surface-600'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div
                              className={`p-2 rounded-lg ${
                                isSelected ? 'bg-accent-500/20' : 'bg-surface-700'
                              }`}
                            >
                              <Icon
                                className={`w-5 h-5 ${
                                  isSelected ? 'text-accent-text' : 'text-surface-400'
                                }`}
                              />
                            </div>
                            <div className="flex-1">
                              <h4 className="font-medium text-surface-50">{suggestion.name}</h4>
                              <p className="text-sm text-surface-400 mt-1">
                                {suggestion.description}
                              </p>
                              <div className="flex items-center gap-3 mt-3">
                                <Badge variant="default">{t('templates.itemsCount', '{{count}} items', { count: suggestion.matchCount })}</Badge>
                                <span className="text-sm text-emerald-text font-medium">
                                  {suggestion.totalSizeFormatted}
                                </span>
                              </div>
                            </div>
                            {isSelected && <ChevronRight className="w-5 h-5 text-accent-text" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="pt-2">
                    <Button type="button" variant="ghost" size="sm" onClick={startBlank}>
                      {t('templates.orStartBlank', 'Or start a blank rule →')}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Easy Setup Mode */}
          {mode === 'easy' && (
            <div className="space-y-6">
              {/* Rule Name */}
              <div>
                <label className="block text-sm font-medium text-surface-200 mb-1">
                  {t('fields.ruleName', 'Rule Name')}
                </label>
                <Input
                  value={easyRuleName}
                  onChange={(e) => setEasyRuleName(e.target.value)}
                  placeholder={t('easy.ruleNamePlaceholder', 'e.g., Clean up unwatched content')}
                />
              </div>

              {/* Episode rules need the Custom Builder; point the way from here. */}
              {easySubject !== 'movie' && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-4 py-3">
                  <ListVideo className="hidden sm:block w-5 h-5 text-cyan-text shrink-0" />
                  <p className="text-sm text-surface-300 flex-1">
                    {t('episodes.easyHint', 'Want to keep shows and only clear out the episodes people have watched?')}
                  </p>
                  <Button type="button" variant="secondary" size="sm" onClick={startEpisodeRule} className="shrink-0">
                    {t('episodes.easyHintAction', 'Set up an episode rule')}
                  </Button>
                </div>
              )}

              {/* Sentence builder */}
              <div className="bg-surface-800/50 rounded-xl p-5 border border-surface-700/50">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <p className="text-sm text-surface-400">
                    {t('easy.sentenceIntro', 'Build your rule as a natural language sentence.')}
                  </p>
                  {easyConditions.length > 1 && (
                    <SegmentedControl<SentenceLogic>
                      value={easyLogic}
                      options={[
                        { value: 'AND', label: t('easy.match.all', 'Match all') },
                        { value: 'OR', label: t('easy.match.any', 'Match any') },
                      ]}
                      onChange={setEasyLogic}
                      ariaLabel={t('easy.match.label', 'How conditions combine')}
                    />
                  )}
                </div>

                <div className="text-surface-100 text-base leading-relaxed">
                  <span className="text-surface-400">{t('easy.markForDeletion', 'Mark for deletion')} </span>

                  {/* Subject selector */}
                  <Dropdown
                    value={easySubject}
                    options={SENTENCE_SUBJECTS.map((s) => ({
                      value: s.value as 'all' | 'movie' | 'show',
                      label: subjectLabels[s.value] ?? s.label,
                    }))}
                    onChange={setEasySubject}
                    ariaLabel={t('easy.subjectLabel', 'Media type')}
                    wrapperClassName="mx-1 inline-flex align-middle"
                  />

                  {/* Rendered conditions: the worded ones read as the sentence */}
                  {easyConditions.length === 0 && (
                    <span className="text-surface-500 italic"> {t('easy.thatEllipsis', 'that...')}</span>
                  )}
                  {worded.map((ac, idx) => {
                    const def = SENTENCE_CONDITIONS.find((d) => d.id === ac.defId);
                    if (!def) return null;

                    return (
                      <span key={ac.defId}>
                        <span className="text-surface-400">
                          {idx === 0 ? ` ${t('easy.that', 'that')} ` : ` ${joiner} `}
                        </span>
                        <span className="text-surface-100">{conditionLabels[def.id] ?? def.label}</span>
                        {def.hasInput && (
                          <>
                            {' '}
                            <input
                              type={typeof ac.value === 'string' ? 'text' : 'number'}
                              value={ac.value}
                              onChange={(e) => {
                                const v =
                                  typeof ac.value === 'string'
                                    ? e.target.value
                                    : Number(e.target.value) || 0;
                                updateEasyConditionValue(ac.defId, v);
                              }}
                              className="inline-block w-20 sm:w-20 mx-1 px-2 py-1 bg-surface-700 border border-surface-600 rounded text-surface-50 text-base font-medium text-center focus:outline-none focus:ring-2 focus:ring-accent-500"
                              inputMode={typeof ac.value === 'string' ? undefined : 'numeric'}
                            />
                            {def.inputSuffix && (
                              <span className="text-surface-400">{conditionSuffixes[def.id] ?? def.inputSuffix}</span>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => removeEasyCondition(ac.defId)}
                          className="inline-flex items-center justify-center ml-1 w-7 h-7 rounded text-surface-500 hover:text-ruby-text hover:bg-ruby-500/10 active:bg-ruby-500/15 transition-colors"
                          title={t('leaf.removeCondition', 'Remove condition')}
                          aria-label={t('leaf.removeCondition', 'Remove condition')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    );
                  })}
                </div>

                {/* Conditions with no wording, edited as in the Custom Builder */}
                {otherEasyConditions.length > 0 && (
                  <div className="mt-4 space-y-2">
                    {otherEasyConditions.map((ac, idx) => (
                      <div key={ac.defId} className="flex items-start gap-2">
                        <span className="text-surface-400 text-base pt-2 w-10 shrink-0">
                          {worded.length === 0 && idx === 0 ? t('easy.that', 'that') : joiner}
                        </span>
                        <div className="flex-1 min-w-0">
                          <SingleConditionEditor
                            leaf={ac.leaf}
                            onChange={(leaf) => updateOtherEasyCondition(ac.defId, leaf)}
                            onRemove={() => removeEasyCondition(ac.defId)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {libraryPicker}

              {/* Add condition chips */}
              <div>
                <label className="block text-sm font-medium text-surface-200 mb-2">
                  {t('easy.addConditions', 'Add Conditions')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {availableEasyConditions.map((def) => (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => addEasyCondition(def.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm bg-surface-800 border border-surface-700 text-surface-300 hover:bg-surface-700 hover:border-surface-600 hover:text-surface-100 active:bg-surface-700 transition-colors min-h-[40px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {conditionLabels[def.id] ?? def.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={addOtherEasyCondition}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm bg-surface-800 border border-dashed border-surface-600 text-surface-300 hover:bg-surface-700 hover:text-surface-100 active:bg-surface-700 transition-colors min-h-[40px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('easy.addOther', 'Any other condition')}
                  </button>
                </div>
              </div>

              {/* Action section (same as custom builder) */}
              {hasEasyConditions && (
                <div className="pt-5 border-t border-surface-700 space-y-5">
                  <div>
                    <label className="block text-sm font-medium text-surface-200 mb-2">
                      {t('fields.gracePeriod', 'Grace Period')}
                    </label>
                    <div className="flex items-center gap-3">
                      <Input
                        type="number"
                        value={easyGracePeriod}
                        onChange={(e) => setEasyGracePeriod(Number(e.target.value))}
                        min={0}
                        max={365}
                        className="w-24"
                      />
                      <span className="text-surface-400">{t('fields.daysBeforeDeletion', 'days before deletion')}</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-surface-200 mb-2">
                      {t('fields.deletionAction', 'Deletion Action')}
                    </label>
                    <Dropdown
                      value={easyDeletionAction}
                      options={deletionActionOptions()}
                      onChange={setEasyDeletionAction}
                      ariaLabel={t('fields.deletionAction', 'Deletion Action')}
                      className="w-full"
                    />
                    <p className="text-xs text-surface-500 mt-1">
                      {deletionActionDescription(easyDeletionAction)}
                    </p>
                  </div>

                  <div>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={easyResetOverseerr}
                        onChange={(e) => setEasyResetOverseerr(e.target.checked)}
                        className="w-4 h-4 rounded border-surface-600 bg-surface-700 text-accent-500 focus:ring-accent-500"
                      />
                      <span className="text-sm font-medium text-surface-100">{t('fields.resetSeerr', 'Reset in Seerr')}</span>
                    </label>
                    <p className="text-xs text-surface-500 mt-1 ml-7">
                      {t('fields.resetSeerrDesc', 'Allow users to re-request this content after deletion.')}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Custom Builder */}
          {mode === 'custom' && (
            <div className="space-y-5">
              {/* Metadata row */}
              <div className="grid grid-cols-1 md:grid-cols-[1fr,auto,auto] gap-3 items-end">
                <div>
                  <label className="block text-sm font-medium text-surface-200 mb-1">
                    {t('fields.ruleName', 'Rule Name')}
                  </label>
                  <Input
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder={t('custom.ruleNamePlaceholder', 'e.g., Clean up low-rated old movies')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-surface-200 mb-1">
                    {t('fields.priority', 'Priority')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value) || 0)}
                    className="w-24 px-3 py-2 bg-surface-800 border border-surface-700 rounded-lg text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-surface-200 mb-1">
                    {t('custom.appliesTo', 'Applies to')}
                  </label>
                  <Dropdown
                    value={mediaType}
                    options={[
                      { value: 'all' as const, label: t('card.allMedia', 'All Media') },
                      { value: 'movie' as const, label: t('custom.movies', 'Movies') },
                      { value: 'show' as const, label: t('custom.tvShows', 'TV Shows') },
                    ]}
                    onChange={setMediaType}
                    ariaLabel={t('custom.appliesTo', 'Applies to')}
                  />
                </div>
              </div>

              {libraryPicker}

              {/* Shown before TV Shows is picked so the option can be found; choosing episodes picks TV Shows. */}
              {mediaType !== 'movie' && (
                <div>
                  <label className="block text-sm font-medium text-surface-200 mb-1">
                    {t('episodes.removeLabel', 'What to remove')}
                  </label>
                  <SegmentedControl
                    value={episodeMode ? 'episodes' : 'items'}
                    options={[
                      {
                        value: 'items' as const,
                        label: mediaType === 'show' ? t('episodes.wholeShow', 'The whole show') : t('episodes.wholeItem', 'Whole movies and shows'),
                      },
                      { value: 'episodes' as const, label: t('episodes.watchedEpisodes', 'Watched episodes') },
                    ]}
                    onChange={(next) => {
                      setRemoveTarget(next);
                      if (next === 'episodes') setMediaType('show');
                      if (next === 'episodes' && deletionAction === 'full_removal') {
                        setDeletionAction('unmonitor_and_delete');
                      }
                    }}
                    ariaLabel={t('episodes.removeLabel', 'What to remove')}
                  />
                  <AnimatedSwap swapKey={episodeMode ? 'episodes' : 'items'}>
                    <p className="text-xs text-surface-500 mt-1">
                      {episodeMode
                        ? t(
                            'episodes.removeHint',
                            'Queues episodes people have finished, even while they are still watching the show. The conditions below pick which shows.'
                          )
                        : t('episodes.wholeShowHint', 'Queues the whole show when it matches.')}
                    </p>
                  </AnimatedSwap>
                </div>
              )}

              <Collapse open={episodeMode} gap={20}>
                <EpisodeOptionsEditor value={episodeOptions} onChange={setEpisodeOptions} />
              </Collapse>

              {/* Tree editor */}
              <div>
                <AnimatedSwap swapKey={episodeMode ? 'episodes' : 'items'}>
                  <label className="block text-sm font-medium text-surface-200 mb-2">
                    {episodeMode
                      ? t('episodes.showConditions', 'Only shows that match (optional)')
                      : t('card.conditionsHeading', 'Conditions')}
                  </label>
                </AnimatedSwap>
                <ConditionEditor
                  node={root}
                  path={[]}
                  depth={0}
                  onUpdate={onUpdate}
                  onAppend={onAppend}
                  onRemove={onRemove}
                />
              </div>

              {/* Action section */}
              <Collapse open={hasConditions || episodeMode} gap={20}>
                <div className="pt-5 border-t border-surface-700 space-y-5">
                  <div>
                    <label className="block text-sm font-medium text-surface-200 mb-2">
                      {t('fields.gracePeriod', 'Grace Period')}
                    </label>
                    <div className="flex items-center gap-3">
                      <Input
                        type="number"
                        value={gracePeriod}
                        onChange={(e) => setGracePeriod(Number(e.target.value))}
                        min={0}
                        max={365}
                        className="w-24"
                      />
                      <span className="text-surface-400">{t('fields.daysBeforeDeletion', 'days before deletion')}</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-surface-200 mb-2">
                      {t('fields.deletionAction', 'Deletion Action')}
                    </label>
                    <Dropdown
                      value={deletionAction}
                      options={
                        episodeMode
                          ? deletionActionOptions().filter((o) => o.value !== 'full_removal')
                          : deletionActionOptions()
                      }
                      onChange={setDeletionAction}
                      ariaLabel={t('fields.deletionAction', 'Deletion Action')}
                      className="w-full"
                    />
                    <p className="text-xs text-surface-500 mt-1">
                      {deletionActionDescription(deletionAction)}
                    </p>
                  </div>

                  <Collapse open={!episodeMode} gap={20}>
                  <div>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={resetOverseerr}
                        onChange={(e) => setResetOverseerr(e.target.checked)}
                        className="w-4 h-4 rounded border-surface-600 bg-surface-700 text-accent-500 focus:ring-accent-500"
                      />
                      <span className="text-sm font-medium text-surface-100">{t('fields.resetSeerr', 'Reset in Seerr')}</span>
                    </label>
                    <p className="text-xs text-surface-500 mt-1 ml-7">
                      {t('fields.resetSeerrDesc', 'Allow users to re-request this content after deletion.')}
                    </p>
                  </div>
                  </Collapse>
                </div>
              </Collapse>

              {/* Phones and tablets have no side panel: the episode preview goes here. */}
              {episodeMode && (
                <div className="lg:hidden">
                  <EpisodePreview
                    root={root}
                    libraryKeys={libraryKeys}
                    options={episodeOptions}
                    deletionAction={deletionAction}
                  />
                </div>
              )}
            </div>
          )}

        </div>

        {/* Preview Panel — side panel on desktop only. On mobile/tablet we
            swap in the floating chip + bottom sheet (see below) for a more
            thumb-friendly layout that doesn't steal half the screen. */}
        <div className="hidden lg:flex lg:w-96 lg:flex-shrink-0 lg:border-l border-surface-700/50 p-6 flex-col overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mode === 'custom' && episodeMode ? 'episodes' : 'items'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="flex flex-col flex-1 min-h-0"
          >
          {mode === 'custom' && episodeMode ? (
            <EpisodePreview
              root={root}
              libraryKeys={libraryKeys}
              options={episodeOptions}
              deletionAction={deletionAction}
            />
          ) : (
          <LivePreview
            root={mode === 'easy' ? easyRoot : root}
            mediaType={mode === 'easy' ? easySubject : mediaType}
            libraryKeys={libraryKeys}
            enabled={mode === 'custom' || mode === 'easy'}
            ruleId={editingRule ? Number(editingRule.id) : undefined}
            deletionAction={mode === 'easy' ? easyDeletionAction : deletionAction}
            // Phones get the forecast in the sheet instead; it's the heavy call.
            showForecast={isDesktop}
          />
          )}
          </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Mobile-only floating live-preview chip + bottom sheet */}
      {!(mode === 'custom' && episodeMode) && (
      <MobilePreviewSheet
        root={mode === 'easy' ? easyRoot : root}
        mediaType={mode === 'easy' ? easySubject : mediaType}
        libraryKeys={libraryKeys}
        enabled={mode === 'custom' || mode === 'easy'}
        ruleId={editingRule ? Number(editingRule.id) : undefined}
        deletionAction={mode === 'easy' ? easyDeletionAction : deletionAction}
      />
      )}
    </div>,
    document.body
  );
}
