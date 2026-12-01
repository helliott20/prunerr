import { z } from 'zod';

// ============================================================================
// Base Types
// ============================================================================

export type MediaType = 'movie' | 'show' | 'episode';
export type MediaStatus = 'monitored' | 'flagged' | 'pending_deletion' | 'deleted' | 'protected';
export type DeletionType = 'automatic' | 'manual';
export type ScanStatus = 'running' | 'completed' | 'failed';
export type RuleAction = 'flag' | 'delete' | 'notify';
export type RuleType = 'age' | 'watch_status' | 'size' | 'quality' | 'custom';

// ============================================================================
// Database Entity Types
// ============================================================================

export interface Setting {
  id: number;
  key: string;
  value: string;
  created_at: string;
  updated_at: string;
}

export interface MediaItem {
  id: number;
  type: MediaType;
  title: string;
  plex_id: string | null;
  sonarr_id: number | null;
  radarr_id: number | null;
  /** Sonarr/Radarr instance the ids above belong to; null is the primary one. */
  arr_instance?: string | null;
  tmdb_id: number | null;
  imdb_id: string | null;
  tvdb_id: number | null;
  year: number | null;
  poster_url: string | null;
  file_path: string | null;
  file_size: number | null;
  resolution: string | null;
  codec: string | null;
  added_at: string | null;
  last_watched_at: string | null;
  play_count: number;
  watched_by: string | null; // JSON array of user names
  status: MediaStatus;
  /** Plex library section key the item was synced from (null for legacy rows). */
  library_key?: string | null;
  marked_at: string | null;
  delete_after: string | null;
  deleted_at: string | null;
  is_protected: boolean;
  protection_reason: string | null;
  // Metadata enrichment (v13)
  genres: string[] | null;
  tags: string[] | null;
  studio: string | null;
  audio_codec: string | null;
  video_codec: string | null;
  hdr: string | null;
  bitrate: number | null;
  runtime_minutes: number | null;
  season_count: number | null;
  episode_count: number | null;
  /** Distinct episodes of a show anyone has watched; null if unknown. */
  watched_episode_count: number | null;
  /** JSON: username → { watched, lastWatched } for shows; null if unknown. */
  episode_progress: string | null;
  series_status: string | null;
  rating_imdb: number | null;
  rating_tmdb: number | null;
  rating_rt: number | null;
  content_rating: string | null;
  original_language: string | null;
  // Who requested this content (from Overseerr / Jellyseerr)
  requested_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RuleCondition {
  field: string;
  operator: string;
  value: unknown;
  params?: Record<string, unknown>;
}

export type RuleMediaType = 'all' | 'movie' | 'show';

/**
 * Settings for a rule that queues a show's watched episodes instead of the
 * whole show. A rule with these set is an "episode rule": its conditions pick
 * the shows, and these pick the episodes.
 */
export interface EpisodeRuleOptions {
  /** Whose finished play counts: anyone's, or every one of `users`. */
  watchedBy: 'anyone' | 'all';
  users: string[];
  /** Days since anyone last played the episode. */
  daysSinceWatched: number;
  /** Only queue a season once every episode in it qualifies. */
  wholeSeasons: boolean;
}

export const EpisodeRuleOptionsSchema = z
  .object({
    watchedBy: z.enum(['anyone', 'all']),
    users: z.array(z.string().min(1).max(200)).max(100).default([]),
    daysSinceWatched: z.number().int().min(0).max(3650),
    wholeSeasons: z.boolean().default(false),
  })
  .refine((o) => o.watchedBy === 'anyone' || o.users.length > 0, {
    message: 'Pick at least one person, or count anyone\'s plays',
    path: ['users'],
  });

export interface Rule {
  id: number;
  name: string;
  profile_id: number | null;
  type: RuleType;
  media_type: RuleMediaType;
  /** Plex library section keys the rule targets. Null/empty = all libraries. */
  library_keys: string[] | null;
  conditions: string; // JSON array of RuleCondition
  action: RuleAction;
  enabled: boolean;
  grace_period_days: number;
  deletion_action: string;
  reset_overseerr: boolean;
  priority: number;
  /** Set for rules that queue watched episodes rather than whole items. */
  episode_options?: EpisodeRuleOptions | null;
  /** Stored episode options that can't be read; the rule is held off until saved again. */
  episode_options_invalid?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: number;
  name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DeletionHistory {
  id: number;
  media_item_id: number | null;
  title: string;
  type: MediaType;
  file_size: number | null;
  deleted_at: string;
  deletion_type: DeletionType;
  deleted_by_rule_id: number | null;
}

export interface ScanHistory {
  id: number;
  started_at: string;
  completed_at: string | null;
  items_scanned: number;
  items_flagged: number;
  status: ScanStatus;
}

// ============================================================================
// API Request/Response Types
// ============================================================================

export interface CreateMediaItemInput {
  type: MediaType;
  title: string;
  plex_id?: string;
  sonarr_id?: number | null;
  radarr_id?: number | null;
  arr_instance?: string | null;
  tmdb_id?: number;
  imdb_id?: string;
  tvdb_id?: number;
  year?: number;
  poster_url?: string;
  file_path?: string;
  file_size?: number;
  resolution?: string;
  codec?: string;
  added_at?: string;
  last_watched_at?: string;
  play_count?: number;
  watched_by?: string[];
  status?: MediaStatus;
  library_key?: string;
  // Metadata enrichment (v13)
  genres?: string[];
  tags?: string[];
  studio?: string;
  audio_codec?: string;
  video_codec?: string;
  hdr?: string;
  bitrate?: number;
  runtime_minutes?: number;
  season_count?: number;
  episode_count?: number;
  watched_episode_count?: number;
  episode_progress?: string;
  series_status?: string;
  rating_imdb?: number;
  rating_tmdb?: number;
  rating_rt?: number;
  content_rating?: string;
  original_language?: string;
  requested_by?: string | null;
}

export interface UpdateMediaItemInput {
  title?: string;
  plex_id?: string;
  sonarr_id?: number | null;
  radarr_id?: number | null;
  arr_instance?: string | null;
  tmdb_id?: number;
  imdb_id?: string;
  tvdb_id?: number;
  year?: number;
  poster_url?: string;
  file_path?: string;
  file_size?: number;
  resolution?: string;
  codec?: string;
  added_at?: string;
  last_watched_at?: string;
  play_count?: number;
  watched_by?: string[];
  status?: MediaStatus;
  marked_at?: string | null;
  delete_after?: string | null;
  deleted_at?: string | null;
  is_protected?: boolean;
  protection_reason?: string;
  deletion_action?: string;
  reset_overseerr?: number;
  matched_rule_id?: number | null;
  library_key?: string;
  // Metadata enrichment (v13)
  genres?: string[];
  tags?: string[];
  studio?: string;
  audio_codec?: string;
  video_codec?: string;
  hdr?: string;
  bitrate?: number;
  runtime_minutes?: number;
  season_count?: number;
  episode_count?: number;
  watched_episode_count?: number;
  episode_progress?: string;
  series_status?: string;
  rating_imdb?: number;
  rating_tmdb?: number;
  rating_rt?: number;
  content_rating?: string;
  original_language?: string;
  requested_by?: string | null;
}

/**
 * Versioned rule-conditions payload. Matches server/src/rules/types.ts
 * RuleConditions, but kept here to avoid route ↔ rules-engine circularity.
 */
export type RuleConditionsPayload =
  | RuleCondition[]
  | { version: 2; root: unknown };

export interface CreateRuleInput {
  episode_options?: EpisodeRuleOptions | null;
  name: string;
  profile_id?: number;
  type: RuleType;
  media_type?: RuleMediaType;
  library_keys?: string[] | null;
  conditions: RuleConditionsPayload;
  action: RuleAction;
  enabled?: boolean;
  gracePeriodDays?: number;
  deletionAction?: string;
  resetOverseerr?: boolean;
  priority?: number;
}

export interface UpdateRuleInput {
  episode_options?: EpisodeRuleOptions | null;
  name?: string;
  profile_id?: number;
  type?: RuleType;
  media_type?: RuleMediaType;
  library_keys?: string[] | null;
  conditions?: RuleConditionsPayload;
  action?: RuleAction;
  enabled?: boolean;
  gracePeriodDays?: number;
  deletionAction?: string;
  resetOverseerr?: boolean;
  priority?: number;
}

export interface SettingInput {
  key: string;
  value: string;
}

export interface MediaItemFilters {
  type?: MediaType;
  status?: MediaStatus;
  search?: string;
  limit?: number;
  offset?: number;
  // Extended filters
  minSize?: number;
  maxSize?: number;
  watched?: boolean; // true = watched (play_count > 0), false = unwatched (play_count = 0)
  unwatchedDays?: number; // Items not watched in X days
  isProtected?: boolean;
  /**
   * When true, exclude soft-deleted tombstone rows (status='deleted') from the
   * results. Used so the library hides deleted items by default unless the
   * caller explicitly filters for status='deleted'.
   */
  excludeDeleted?: boolean;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// ============================================================================
// Service Configuration Types
// ============================================================================

export interface PlexConfig {
  url: string;
  token: string;
}

export interface JellyfinConfig {
  url: string;
  apiKey: string;
}

export interface MediaServerConfig {
  /** 'plex' | 'jellyfin' | 'emby'. Validated by the media server factory. */
  type: string;
}

export interface TautulliConfig {
  url: string;
  apiKey: string;
}

export interface TracearrConfig {
  url: string;
  apiKey: string;
}

export interface SonarrConfig {
  url: string;
  apiKey: string;
}

export interface RadarrConfig {
  url: string;
  apiKey: string;
}

export interface OverseerrConfig {
  url: string;
  apiKey: string;
}

export interface DiscordConfig {
  webhookUrl: string;
}

export interface UnraidConfig {
  url: string;
  apiKey: string;
}

/**
 * Anonymous install-count telemetry. `endpoint` empty means telemetry is inert
 * — nothing is sent and no install ID is generated.
 */
export interface TelemetryConfig {
  endpoint: string;
  enabled: boolean;
}

export interface AnnouncementsConfig {
  /** The remote "What's new" feed. Empty means never fetched. */
  endpoint: string;
}

export interface AppConfig {
  port: number;
  nodeEnv: string;
  dbPath: string;
  logLevel: string;
  mediaServer: MediaServerConfig;
  plex: PlexConfig;
  jellyfin: JellyfinConfig;
  tautulli: TautulliConfig;
  tracearr: TracearrConfig;
  sonarr: SonarrConfig;
  radarr: RadarrConfig;
  overseerr: OverseerrConfig;
  discord: DiscordConfig;
  unraid: UnraidConfig;
  telemetry: TelemetryConfig;
  announcements: AnnouncementsConfig;
}

// ============================================================================
// Zod Validation Schemas
// ============================================================================

export const MediaTypeSchema = z.enum(['movie', 'show', 'episode']);
export const MediaStatusSchema = z.enum(['monitored', 'flagged', 'pending_deletion', 'deleted', 'protected']);
export const RuleActionSchema = z.enum(['flag', 'delete', 'notify']);
export const RuleTypeSchema = z.enum(['age', 'watch_status', 'size', 'quality', 'custom']);
export const DeletionTypeSchema = z.enum(['automatic', 'manual']);

export const RuleConditionSchema = z.object({
  field: z.string(),
  operator: z.string(),
  value: z.unknown(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/**
 * v2 nested condition tree — accepted alongside legacy flat conditions.
 * The shape is validated lazily by the route layer's `validateConditionTree`.
 */
export const ConditionsV2Schema = z.object({
  version: z.literal(2),
  root: z.object({
    kind: z.enum(['condition', 'group']),
  }).passthrough(),
});

/**
 * Accepts either v1 flat array OR v2 `{version:2, root}` object.
 */
export const RuleConditionsInputSchema = z.union([
  z.array(RuleConditionSchema),
  ConditionsV2Schema,
]);

export const CreateMediaItemSchema = z.object({
  type: MediaTypeSchema,
  title: z.string().min(1),
  plex_id: z.string().optional(),
  sonarr_id: z.number().optional(),
  radarr_id: z.number().optional(),
  poster_url: z.string().url().optional(),
  file_path: z.string().optional(),
  file_size: z.number().positive().optional(),
  resolution: z.string().optional(),
  codec: z.string().optional(),
  added_at: z.string().datetime().optional(),
  last_watched_at: z.string().datetime().optional(),
  play_count: z.number().min(0).optional(),
  watched_by: z.array(z.string()).optional(),
  status: MediaStatusSchema.optional(),
});

export const UpdateMediaItemSchema = z.object({
  title: z.string().min(1).optional(),
  poster_url: z.string().url().nullable().optional(),
  file_path: z.string().nullable().optional(),
  file_size: z.number().positive().nullable().optional(),
  resolution: z.string().nullable().optional(),
  codec: z.string().nullable().optional(),
  last_watched_at: z.string().datetime().nullable().optional(),
  play_count: z.number().min(0).optional(),
  watched_by: z.array(z.string()).optional(),
  status: MediaStatusSchema.optional(),
  marked_at: z.string().datetime().nullable().optional(),
  delete_after: z.string().datetime().nullable().optional(),
  is_protected: z.boolean().optional(),
  protection_reason: z.string().nullable().optional(),
});

// Accept 'tv' from client and convert to 'show' for database
export const RuleMediaTypeSchema = z.union([
  z.literal('all'),
  z.literal('movie'),
  z.literal('show'),
  z.literal('tv'),
]).transform((val): 'all' | 'movie' | 'show' => val === 'tv' ? 'show' : val);

export const DeletionActionSchema = z.enum(['unmonitor_only', 'delete_files_only', 'unmonitor_and_delete', 'full_removal']);

/**
 * Plex library section keys targeted by a rule. Empty array and null both
 * mean "all libraries" and are normalized to null at the repository layer.
 */
export const RuleLibraryKeysSchema = z
  .array(z.string().min(1))
  .max(100)
  .nullable();

export const CreateRuleSchema = z.object({
  name: z.string().min(1),
  profile_id: z.number().optional(),
  type: RuleTypeSchema,
  // Accept both snake_case and camelCase for mediaType
  media_type: RuleMediaTypeSchema.optional(),
  mediaType: RuleMediaTypeSchema.optional(),
  // Accept both snake_case and camelCase for libraryKeys
  library_keys: RuleLibraryKeysSchema.optional(),
  libraryKeys: RuleLibraryKeysSchema.optional(),
  conditions: RuleConditionsInputSchema,
  action: RuleActionSchema,
  enabled: z.boolean().optional().default(true),
  gracePeriodDays: z.number().optional(),
  deletionAction: DeletionActionSchema.optional(),
  resetOverseerr: z.boolean().optional(),
  priority: z.number().int().min(0).max(100).optional().default(0),
  episode_options: EpisodeRuleOptionsSchema.nullable().optional(),
  episodeOptions: EpisodeRuleOptionsSchema.nullable().optional(),
}).transform(({ mediaType, libraryKeys, episodeOptions, ...rest }) => ({
  ...rest,
  media_type: rest.media_type || mediaType || 'all',
  library_keys: rest.library_keys !== undefined ? rest.library_keys : libraryKeys ?? null,
  episode_options: rest.episode_options !== undefined ? rest.episode_options : episodeOptions ?? null,
}));

export const UpdateRuleSchema = z.object({
  name: z.string().min(1).optional(),
  profile_id: z.number().nullable().optional(),
  type: RuleTypeSchema.optional(),
  media_type: RuleMediaTypeSchema.optional(),
  mediaType: RuleMediaTypeSchema.optional(),
  library_keys: RuleLibraryKeysSchema.optional(),
  libraryKeys: RuleLibraryKeysSchema.optional(),
  conditions: RuleConditionsInputSchema.optional(),
  action: RuleActionSchema.optional(),
  enabled: z.boolean().optional(),
  gracePeriodDays: z.number().optional(),
  deletionAction: DeletionActionSchema.optional(),
  resetOverseerr: z.boolean().optional(),
  priority: z.number().int().min(0).max(100).optional(),
  episode_options: EpisodeRuleOptionsSchema.nullable().optional(),
  episodeOptions: EpisodeRuleOptionsSchema.nullable().optional(),
}).transform(({ mediaType, libraryKeys, episodeOptions, ...rest }) => ({
  ...rest,
  media_type: rest.media_type || mediaType,
  library_keys: rest.library_keys !== undefined ? rest.library_keys : libraryKeys,
  episode_options: rest.episode_options !== undefined ? rest.episode_options : episodeOptions,
}));

export const SettingInputSchema = z.object({
  key: z.string().min(1),
  value: z.string(),
});

export const MediaItemFiltersSchema = z.object({
  type: MediaTypeSchema.optional(),
  status: MediaStatusSchema.optional(),
  search: z.string().optional(),
  limit: z.coerce.number().min(1).max(100).optional().default(50),
  offset: z.coerce.number().min(0).optional().default(0),
});
