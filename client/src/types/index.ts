import type { SupportedLanguage } from '@/i18n/languages';

// Media Types
export type MediaType = 'movie' | 'tv';
export type MediaStatus = 'active' | 'queued' | 'protected' | 'deleted';

export interface MediaItem {
  id: string;
  title: string;
  type: MediaType;
  year?: number;
  size: number;
  posterUrl?: string;
  watched: boolean;
  lastWatched?: string;
  addedAt: string;
  status: MediaStatus;
  isProtected: boolean;
  /** Collection info if protection is derived from a protected collection. */
  protectedByCollection?: { id: number; title: string } | null;
  plexId?: string;
  sonarrId?: number;
  radarrId?: number;
  /** Sonarr/Radarr instance the ids above belong to; absent means the primary one. */
  arrInstance?: string | null;
  /** TVDB ID for TV shows */
  tvdbId?: number;
  /** TMDB ID for movies and shows */
  tmdbId?: number;
  /** IMDB ID (e.g., tt1234567) */
  imdbId?: string;
  playCount?: number;
  watchedBy?: string[];
  resolution?: string;
  codec?: string;
  /** In-progress show that Settings → Safety keeps rules away from. */
  inProgressProtected?: boolean;
  /** Queued items only: what deleting it will do. */
  deletionAction?: DeletionAction;
  /** Queued items only: whether deleting it resets the Seerr request. */
  resetOverseerr?: boolean;
}

// Library
export interface LibraryFilters {
  search?: string;
  page: number;
  limit: number;
  type?: MediaType;
  status?: 'watched' | 'unwatched' | 'queued' | 'deleted';
  sortBy: string;
  sortOrder: 'asc' | 'desc';
}

export interface LibraryResponse {
  items: MediaItem[];
  total: number;
  page: number;
  totalPages: number;
}

// Deletion Actions
export type DeletionAction =
  | 'unmonitor_only'
  | 'delete_files_only'
  | 'unmonitor_and_delete'
  | 'full_removal';

// Localised labels/descriptions for these actions live in
// `client/src/lib/deletionActions.ts` (they're translated UI strings, not data).

// Rules
export type ConditionType =
  | 'unwatched_days'
  | 'last_watched_days'
  | 'size_greater'
  | 'added_before';

export type RuleType = 'age' | 'watch_status' | 'size' | 'quality' | 'custom';
export type RuleAction = 'flag' | 'delete' | 'notify';

export interface RuleCondition {
  type?: ConditionType;
  field?: string;  // New format uses field instead of type
  operator?: string;
  value: string | number | boolean | string[] | number[];
  params?: Record<string, unknown>;
}

// v2 nested condition tree types (mirrors server/src/rules/types.ts)
export type GroupLogic = 'AND' | 'OR' | 'NOT';

export interface ConditionLeaf {
  kind: 'condition';
  field: string;
  operator: string;
  value: unknown;
  params?: Record<string, unknown>;
  /** Client-only: stable id for React keys. Stripped before sending to server. */
  _uiId?: string;
}

export interface ConditionGroupNode {
  kind: 'group';
  logic: GroupLogic;
  children: ConditionNode[];
  /** Client-only: stable id for React keys. Stripped before sending to server. */
  _uiId?: string;
}

export type ConditionNode = ConditionLeaf | ConditionGroupNode;

export interface RuleConditionsV2 {
  version: 2;
  root: ConditionNode;
}

export interface Rule {
  id: string;
  name: string;
  type: RuleType;
  action: RuleAction;
  enabled: boolean;
  mediaType: 'all' | MediaType;
  /** Plex library section keys the rule targets. Empty/undefined = all libraries. */
  libraryKeys?: string[];
  /** v1 legacy flat array OR v2 tree. Server returns `conditionsV2` for tree form. */
  conditions: RuleCondition[] | RuleConditionsV2;
  /** v2 tree form populated by server on read. */
  conditionsV2?: RuleConditionsV2;
  gracePeriodDays: number;
  deletionAction?: DeletionAction;
  resetOverseerr?: boolean;
  priority?: number;
  /** Set for rules that queue a show's watched episodes instead of the whole show. */
  episodeOptions?: EpisodeRuleOptions | null;
  createdAt: string;
  updatedAt: string;
}

/** Which watched episodes an episode rule queues. */
export interface EpisodeRuleOptions {
  /** Whose finished play counts: anyone's, or every one of `users`. */
  watchedBy: 'anyone' | 'all';
  users: string[];
  /** Days since anyone last played the episode. */
  daysSinceWatched: number;
  /** Only queue a season once every episode in it qualifies. */
  wholeSeasons: boolean;
}

/** POST /api/rules/preview-episodes */
export interface EpisodeRulePreview {
  showsChecked: number;
  showsMatched: number;
  showsProtected: number;
  showsUnavailable: number;
  episodesMatched: number;
  alreadyQueued: number;
  storageFreedGB: number;
  /** Stopped early after looking up the first shows in Sonarr. */
  truncated?: boolean;
  /** No watch history has been collected, so nothing can match. */
  noWatchHistory?: boolean;
  shows: Array<{
    id: number;
    title: string;
    posterUrl: string | null;
    size: number;
    episodes: Array<{
      code: string;
      title: string;
      size: number;
      alreadyQueued: boolean;
      watchedBy: string[];
      lastPlayed: string | null;
    }>;
  }>;
}

// Queue
export interface QueueItem {
  id: string;
  mediaItemId: string;
  /** 'media' is a whole movie/show; 'episode' is a single queued episode. */
  kind?: 'media' | 'episode';
  title: string;
  type: MediaType;
  size: number;
  posterUrl?: string;
  queuedAt: string;
  deleteAt: string;
  matchedRule?: string;
  ruleId?: string;
  daysRemaining?: number;
  deletionAction: DeletionAction;
  deletionActionLabel: string;
  resetOverseerr: boolean;
  requestedBy?: string;
  tmdbId?: number;
  overseerrResetAt?: string;
  seasonNumber?: number;
  episodeNumber?: number;
}

// History
export interface HistoryItem {
  id: string;
  /** Media item this entry was deleted from; null when the row was pruned. */
  mediaId?: number | null;
  title: string;
  type: MediaType;
  year?: number;
  size: number;
  deletedAt: string;
  deletionReason: 'rule' | 'manual';
  matchedRule?: string;
  ruleId?: string;
  deletionAction?: DeletionAction;
  overseerrReset?: boolean;
  tmdbId?: number;
}

export interface HistoryFilters {
  search?: string;
  page: number;
  limit: number;
  dateRange: 'all' | '7d' | '30d' | '90d';
}

export interface HistoryResponse {
  items: HistoryItem[];
  total: number;
  stats: {
    totalDeleted: number;
    totalSpaceReclaimed: number;
  };
}

// Stats
export interface DashboardStats {
  totalStorage: number;
  usedStorage: number;
  reclaimableSpace: number;
  movieCount: number;
  tvShowCount: number;
  tvEpisodeCount: number;
  unwatchedMovies: number;
  unwatchedShows: number;
  itemsMarkedForDeletion: number;
  scannedToday: number;
  scanTrend: number;
  reclaimedThisWeek: number;
  reclaimedTrend: number;
  activeRules: number;
  collectionCount: number;
  protectedCollections: number;

  // Disk-pressure / real free space (best-effort; null when unreadable)
  diskPressureEnabled?: boolean;
  diskObserveOnly?: boolean;
  diskFreeBytes?: number | null;
  diskTotalBytes?: number | null;
  diskUsedBytes?: number | null;
  diskTargetBytes?: number | null;
  diskCriticalBytes?: number | null;
  diskPressureSeverity?: 'ok' | 'soft' | 'critical' | null;
}

export interface UpcomingDeletion {
  id: string;
  /** Library item behind this queue entry — an episode entry points at its show. */
  mediaItemId?: string;
  title: string;
  type: MediaType;
  size: number;
  deleteAt: string;
}

export interface Recommendation {
  id: string;
  title: string;
  type: MediaType;
  size: number;
  posterUrl?: string;
  lastWatched?: string;
  daysSinceWatched?: number;
  neverWatched: boolean;
  addedAt: string;
  playCount: number;
  reason: string;
}

export interface RecommendationsResponse {
  items: Recommendation[];
  total: number;
  totalReclaimableSpace: number;
  criteria: {
    unwatchedDays: number;
  };
}

// Collections
export interface Collection {
  id: number;
  tmdbId: number;
  title: string;
  overview?: string;
  itemCount: number;
  isProtected: boolean;
  protectionReason?: string | null;
  posterUrl?: string | null;
  protectedAt?: string | null;
  lastSyncedAt?: string | null;
}

// Storage Snapshots
export interface StorageSnapshot {
  totalSize: number;
  movieSize: number;
  showSize: number;
  itemCount: number;
  movieCount: number;
  showCount: number;
  spaceReclaimed: number;
  capturedAt: string;
}

// Settings
export interface ServiceConnection {
  url?: string;
  apiKey?: string;
  token?: string;
  enabled?: boolean;
  /** Display name; only Sonarr and Radarr use it (e.g. "Sonarr HD"). */
  name?: string;
}

export type ArrType = 'sonarr' | 'radarr';

/**
 * An additional Sonarr or Radarr instance (the first of each lives in
 * `services.sonarr` / `services.radarr`). `id` is `<type>-<suffix>` and never
 * changes, so rules and items can refer to it.
 */
export interface ArrInstance {
  id: string;
  name: string;
  url: string;
  apiKey: string;
  enabled?: boolean;
}

export interface NotificationSettings {
  discordEnabled: boolean;
  discordWebhook?: string;
  scanNotify?: 'always' | 'flagged_only' | 'never';
  notifyOnQueue?: boolean;
  notifyBeforeDeletion?: boolean;
  notifyOnDeletion?: boolean;
  // Language for outgoing notification text (Discord). Persisted as
  // `notifications_language` and read server-side at send time.
  language?: SupportedLanguage;
}

export interface ScheduleSettings {
  enabled: boolean;
  interval: 'hourly' | 'daily' | 'weekly';
  time: string;
  dayOfWeek?: number;  // 0-6, Sunday=0, only used when interval='weekly'
  autoProcess: boolean;
  historyLookbackDays?: number;
}

export interface PlexSyncSettings {
  enabled: boolean;
  interval: 'hourly' | 'daily' | 'weekly';
  time: string;
  dayOfWeek?: number;  // 0-6, Sunday=0, only used when interval='weekly'
}

export interface DisplaySettings {
  dateFormat: 'relative' | 'absolute' | 'iso';
  timeFormat: '12h' | '24h';
  fileSizeUnit: 'auto' | 'MB' | 'GB' | 'TB';
  language: SupportedLanguage;
}

/** Which media server backend Prunerr reads the library from. */
export type MediaServerType = 'plex' | 'jellyfin' | 'emby';

export interface Settings {
  /** Defaults to 'plex' when the server has never been told otherwise. */
  mediaServerType?: MediaServerType;
  services: {
    plex?: ServiceConnection;
    /** Shared by Jellyfin and Emby; mediaServerType says which is in use. */
    jellyfin?: ServiceConnection;
    tautulli?: ServiceConnection;
    tracearr?: ServiceConnection;
    sonarr?: ServiceConnection;
    radarr?: ServiceConnection;
    overseerr?: ServiceConnection;
    unraid?: ServiceConnection;
  };
  notifications?: NotificationSettings;
  schedule?: ScheduleSettings;
  plexSync?: PlexSyncSettings;
  display?: DisplaySettings;
  watchHistory?: { provider?: string; lookback_days?: string };
  exclusionPatterns?: Array<{ field: string; operator: string; value: string }>;
  excludedLibraryKeys?: string[];
  webhooks?: WebhookTarget[];
  /** Additional Sonarr/Radarr instances, beyond the primary one of each. */
  arrInstances?: Record<ArrType, ArrInstance[]>;
  diskPressure?: DiskPressureSettings;
  inProgress?: InProgressSettings;
  /** Setting keys (e.g. `sonarr_url`) set by environment variables; read-only in the UI. */
  envManaged?: string[];
}

/** Settings → Safety: keep rules away from shows someone is part-way through. */
export interface InProgressSettings {
  protect?: boolean;
  /** An episode must have been watched within this many days. */
  recentDays?: number;
}

// Events a webhook target / notification can opt into. Mirrors the server
// NotificationEvent union.
export type NotificationEventName =
  | 'ITEMS_MARKED'
  | 'DELETION_IMMINENT'
  | 'DELETION_COMPLETE'
  | 'SCAN_COMPLETE'
  | 'SCAN_ERROR'
  | 'DELETION_ERROR'
  | 'DISK_PRESSURE_TRIGGERED';

export interface WebhookTarget {
  id: string;
  name?: string;
  url: string;
  events: NotificationEventName[];
  enabled: boolean;
  secret?: string;
  /** Extra request headers, e.g. Authorization. */
  headers?: WebhookHeader[];
}

export interface WebhookHeader {
  name: string;
  value: string;
}

export interface DiskPressureSettings {
  enabled?: boolean;
  observeOnly?: boolean;
  paths?: string[];
  targetMode?: 'percent' | 'absolute';
  targetValue?: number;
  criticalValue?: number;
  bufferGb?: number;
  softGraceDays?: number;
  criticalGraceDays?: number;
  criticalAutoProcess?: boolean;
  deletionAction?: string;
  maxItemsPerRun?: number;
  maxGbPerRun?: number;
  intervalMinutes?: number;
  unwatchedDays?: number;
}

// Unraid Types
export interface UnraidDisk {
  name: string;
  device: string;
  size: number;
  used: number;
  free: number;
  usedPercent: number;
  temp?: number;
  status: 'active' | 'standby' | 'error' | 'unknown';
  /** Unraid's array roles, or `drive` for a Sonarr/Radarr media drive. */
  type: 'data' | 'parity' | 'cache' | 'drive';
  filesystem?: string;
  /** Sonarr/Radarr drives: the media root folders on it, and which apps. */
  rootFolders?: string[];
  apps?: Array<'sonarr' | 'radarr'>;
}

export interface UnraidStats {
  configured: boolean;
  arrayState: 'Started' | 'Stopped' | 'Syncing' | 'Unknown';
  totalCapacity: number;
  usedCapacity: number;
  freeCapacity: number;
  usedPercent: number;
  disks: UnraidDisk[];
  lastUpdated: string;
  trend?: number[];
  growthPerMonth?: number;
  forecastFullMonths?: number;
  health?: {
    parityValid: boolean;
    lastParityCheck?: string;
    smartWarnings?: number;
    spinDownEligible?: number;
  };
}

/** Where storage numbers come from. */
export type StorageSource = 'unraid' | 'arr';

/**
 * Storage from Unraid or Sonarr/Radarr, in Unraid's shape so every storage
 * view reads either. Unraid-only fields (array state, parity) are absent for
 * Sonarr/Radarr.
 */
export interface StorageStats extends Omit<UnraidStats, 'arrayState'> {
  arrayState?: UnraidStats['arrayState'];
  /** The source these numbers come from; null when none is connected. */
  source: StorageSource | null;
  /** The saved choice; 'auto' prefers Unraid, then Sonarr/Radarr. */
  preference: 'auto' | StorageSource;
  /** Which sources are connected, for offering a switch. */
  available: Record<StorageSource, boolean>;
  failedApps?: Array<'sonarr' | 'radarr'>;
  error?: string;
}

// API Response Types
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Activity Log Types
export interface ActivityLogEntry {
  id: number;
  eventType: 'scan' | 'deletion' | 'rule_match' | 'protection' | 'manual_action' | 'error';
  action: string;
  actorType: 'scheduler' | 'user' | 'rule';
  actorId: string | null;
  actorName: string | null;
  targetType: string | null;
  targetId: number | null;
  targetTitle: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ActivityFilters {
  page: number;
  limit: number;
  dateRange: '24h' | '7d' | '30d' | 'all';
  eventTypes?: string[];
  actorTypes?: string[];
  search?: string;
}

export interface ActivityLogResponse {
  items: ActivityLogEntry[];
  total: number;
  page: number;
  limit: number;
}

// Health Status Types
export interface ServiceHealthStatus {
  service: string;
  /** Display name of an additional Sonarr/Radarr instance ("Radarr 4K"). */
  label?: string;
  /** Which app a Sonarr/Radarr entry is; additional instances have their own `service` id. */
  kind?: 'sonarr' | 'radarr';
  configured: boolean;
  connected: boolean;
  responseTimeMs?: number;
  error?: string;
  lastChecked: string;
}

export interface SchedulerStatus {
  isRunning: boolean;
  lastScan: string | null;
  nextRun: string | null;
  scanSchedule: string;
  lastSync: string | null;           // last successful Plex sync
  lastSyncAt: string | null;         // last sync attempt finish (success OR failure)
  lastSyncSuccess: boolean | null;
  nextSync: string | null;
  syncSchedule: string;
}

export interface SystemHealthResponse {
  services: ServiceHealthStatus[];
  scheduler: SchedulerStatus;
  overall: 'healthy' | 'degraded' | 'unhealthy';
}

/** One day in the Schedule card's cadence ribbon (GET /api/scan/cadence). */
export interface ScanCadenceRun {
  date: string;                       // ISO timestamp (real event, or noon filler)
  status: 'ok' | 'skipped' | 'failed';
  files: number;                      // items pruned that day
  gb: number;                         // storage reclaimed, GB
  dur: number;                        // scan duration, seconds (0 if no scan ran)
  flagged: number;                    // items the day's scan flagged (pruning may lag)
  timed: boolean;                     // whether `date` reflects a real timestamp
}

// Sonarr Series Detail Types (GET /api/library/:id/sonarr)
export type SonarrEpisodeState =
  | 'downloaded'
  | 'downloading'
  | 'missing'
  | 'unaired'
  | 'unmonitored';

export interface SonarrEpisodeFileSummary {
  id: number;
  size: number;
  relativePath?: string;
  path?: string;
  dateAdded?: string;
  quality?: string;
  qualityRevision?: 'PROPER' | 'REPACK';
  qualityCutoffNotMet: boolean;
  releaseGroup?: string;
  sceneName?: string;
  languages?: string[];
  resolution?: string;
  videoCodec?: string;
  videoBitrate?: number;
  audioCodec?: string;
  audioChannels?: number;
  subtitles?: string[];
  runTime?: string;
}

export interface SonarrEpisodeDownload {
  status: string;
  state?: string;
  progress: number;
  size: number;
  sizeleft: number;
  estimatedCompletionTime?: string;
  errorMessage?: string;
  title?: string;
}

/** A queued deletion for one episode. */
export interface SonarrEpisodeQueued {
  id: number;
  action: string;
  markedAt: string;
  deleteAfter: string;
}

export interface SonarrEpisodeSummary {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  airDateUtc?: string;
  monitored: boolean;
  hasFile: boolean;
  state: SonarrEpisodeState;
  file?: SonarrEpisodeFileSummary;
  download?: SonarrEpisodeDownload;
  queued?: SonarrEpisodeQueued;
  /** Who played this episode on the media server, most recent first. */
  watchedBy?: SonarrEpisodeViewer[];
}

/** One person's watching of one episode. */
export interface SonarrEpisodeViewer {
  user: string;
  lastWatched: string;
  /** True once any of their plays finished. */
  watched: boolean;
  plays: number;
}

export interface SonarrSeasonSummary {
  seasonNumber: number;
  monitored: boolean;
  episodeCount: number;
  airedCount: number;
  episodeFileCount: number;
  sizeOnDisk: number;
  missingCount: number;
  downloadingCount: number;
  cutoffUnmetCount: number;
  queuedCount: number;
  percentComplete: number;
  episodes: SonarrEpisodeSummary[];
}

export interface SonarrSeriesSummary {
  id: number;
  title: string;
  status: string;
  ended: boolean;
  monitored: boolean;
  seriesType: string;
  network?: string;
  path?: string;
  rootFolderPath?: string;
  qualityProfileId?: number;
  qualityProfileName?: string;
  runtime?: number;
  certification?: string;
  genres: string[];
  tags: string[];
  added?: string;
  previousAiring?: string;
  nextAiring?: string;
  airTime?: string;
}

export interface SonarrSeriesTotals {
  seasonCount: number;
  episodeCount: number;
  airedCount: number;
  episodeFileCount: number;
  sizeOnDisk: number;
  missingCount: number;
  downloadingCount: number;
  cutoffUnmetCount: number;
  queuedCount: number;
  percentComplete: number;
}

/**
 * `configured` is false when no Sonarr connection is set up; `linked` is false
 * when Sonarr is connected but this item has no matching series.
 */
export interface SonarrSeriesDetailResponse {
  configured: boolean;
  linked: boolean;
  fetchedAt?: string;
  series?: SonarrSeriesSummary;
  totals?: SonarrSeriesTotals;
  seasons?: SonarrSeasonSummary[];
  /** Recent Sonarr history for the series, newest first. */
  history?: SonarrHistoryEvent[];
}

export type SonarrHistoryEventType = 'grabbed' | 'imported' | 'upgraded' | 'deleted' | 'failed';

export interface SonarrHistoryEvent {
  id: number;
  episodeId: number;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string;
  eventType: SonarrHistoryEventType;
  date: string;
  quality?: string;
  sourceTitle?: string;
}

/** Deletion actions that apply to a single episode (no full series removal). */
export type EpisodeDeletionAction = 'unmonitor_only' | 'delete_files_only' | 'unmonitor_and_delete';

export interface EpisodeDeletionRequest {
  episodeIds?: number[];
  seasonNumbers?: number[];
  deletionAction: EpisodeDeletionAction;
  gracePeriodDays: number;
  /** 'now' bypasses the grace period and deletes straight away. */
  mode: 'queue' | 'now';
}

export interface EpisodeDeletionResult {
  queued: number;
  alreadyQueued: number;
  deleted: number;
  failed: number;
  freedBytes: number;
  errors?: Array<{ title: string; error?: string }>;
}

// Forecast: when current rules will reach each item (GET /api/forecast)
export type ForecastCertainty = 'predictable' | 'conditional';

export interface ForecastReason {
  field: string;
  operator: string;
  value: unknown;
  params?: Record<string, unknown>;
  /** The item's value on the eligibility day, for plain fields. */
  actual: unknown;
  /** Under a NONE group: the rule matches because this condition is false. */
  negated?: boolean;
}

export interface ForecastEntry {
  id: number;
  title: string;
  type: 'movie' | 'show';
  year: number | null;
  libraryKey: string | null;
  posterUrl: string | null;
  sizeBytes: number;
  /** What deleting it frees: 0 when the rule only unmonitors. */
  freesBytes: number;
  playCount: number;
  lastWatchedAt: string | null;
  addedAt: string | null;
  eligibleAt: string;
  deleteAt: string;
  queued: boolean;
  eligibleNow: boolean;
  ruleId: number | null;
  ruleName: string | null;
  certainty: ForecastCertainty;
  reasons: ForecastReason[];
}

export interface ForecastResult {
  generatedAt: string;
  horizonDays: number;
  items: ForecastEntry[];
  rules: Array<{ id: number; name: string }>;
  skipped: { protected: number; excluded: number; flagOrNotify: number };
  deleteRuleCount: number;
  storage: {
    configured: boolean;
    source: StorageSource | null;
    freeBytes: number | null;
    totalBytes: number | null;
    driveCount: number;
  };
  scanEnabled: boolean;
  autoProcess: boolean;
  diskPressureActive: boolean;
}

/** One media server play of an item (GET /api/library/:id/plays). */
export interface ItemPlay {
  user: string;
  stoppedAt: string;
  watched: boolean;
  title: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
}
