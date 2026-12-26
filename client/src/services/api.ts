import axios, { AxiosError, AxiosInstance } from 'axios';
import type {
  WebhookHeader,
  MediaItem,
  LibraryFilters,
  LibraryResponse,
  Rule,
  QueueItem,
  HistoryFilters,
  HistoryResponse,
  DashboardStats,
  UpcomingDeletion,
  RecommendationsResponse,
  Settings,
  ServiceConnection,
  ApiResponse,
  StorageSource,
  StorageStats,
  ForecastResult,
  ActivityFilters,
  ActivityLogEntry,
  ActivityLogResponse,
  SystemHealthResponse,
  ScanCadenceRun,
  StorageSnapshot,
  SonarrSeriesDetailResponse,
  EpisodeRuleOptions,
  EpisodeRulePreview,
  ItemPlay,
  EpisodeDeletionRequest,
  EpisodeDeletionResult,
} from '@/types';
import { SIGNED_OUT_EVENT } from '@/services/auth';
import { normalizeActivityEntry } from '@/lib/activityFormatter';

// Create axios instance
const api: AxiosInstance = axios.create({
  baseURL: '/api',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Extended error response type
interface ApiErrorResponse {
  error?: string;
  details?: string;
  success?: boolean;
}

// Response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorResponse>) => {
    if (error.response?.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));

    const errorData = error.response?.data;
    const message = errorData?.error || error.message || 'An error occurred';
    const details = errorData?.details;

    // Create a detailed error message
    const fullMessage = details ? `${message}\n\n${details}` : message;
    console.error('API Error:', fullMessage);

    return Promise.reject(new Error(fullMessage));
  }
);

// Dashboard APIs
export const dashboardApi = {
  getStats: async (): Promise<DashboardStats> => {
    const { data } = await api.get<ApiResponse<DashboardStats>>('/stats');
    return data.data!;
  },

  getRecentActivity: async (): Promise<ActivityLogEntry[]> => {
    const { data } = await api.get<ApiResponse<ActivityLogEntry[]>>('/activity/recent?excludeEventTypes=scan');
    return (data.data || []).map(normalizeActivityEntry);
  },

  getUpcomingDeletions: async (): Promise<UpcomingDeletion[]> => {
    const { data } = await api.get<ApiResponse<UpcomingDeletion[]>>('/queue/upcoming');
    return data.data || [];
  },

  getStorageHistory: async (days = 30): Promise<StorageSnapshot[]> => {
    const { data } = await api.get<ApiResponse<StorageSnapshot[]>>(`/stats/storage-history?days=${days}`);
    return data.data || [];
  },

  getRecommendations: async (limit = 10, unwatchedDays = 90): Promise<RecommendationsResponse> => {
    const params = new URLSearchParams();
    params.append('limit', String(limit));
    params.append('unwatchedDays', String(unwatchedDays));
    const { data } = await api.get<ApiResponse<RecommendationsResponse>>(`/stats/recommendations?${params}`);
    return data.data!;
  },
};

// Library APIs
export const libraryApi = {
  getItems: async (filters: LibraryFilters): Promise<LibraryResponse> => {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    // Map client type 'tv' to server type 'show'
    if (filters.type) params.append('type', filters.type === 'tv' ? 'show' : filters.type);
    if (filters.status) params.append('status', filters.status);
    params.append('page', String(filters.page));
    params.append('limit', String(filters.limit));
    params.append('sortBy', filters.sortBy);
    params.append('sortOrder', filters.sortOrder);

    const { data } = await api.get<ApiResponse<LibraryResponse>>(`/library?${params}`);
    return data.data!;
  },

  getItem: async (id: string): Promise<MediaItem> => {
    const { data } = await api.get<ApiResponse<MediaItem>>(`/library/${id}`);
    return data.data!;
  },

  getPlays: async (id: string): Promise<ItemPlay[]> => {
    const { data } = await api.get<ApiResponse<ItemPlay[]>>(`/library/${id}/plays`);
    return data.data ?? [];
  },

  getSonarrDetail: async (id: string): Promise<SonarrSeriesDetailResponse> => {
    const { data } = await api.get<ApiResponse<SonarrSeriesDetailResponse>>(`/library/${id}/sonarr`);
    return data.data!;
  },

  deleteSonarrEpisodes: async (
    id: string,
    request: EpisodeDeletionRequest
  ): Promise<EpisodeDeletionResult> => {
    const { data } = await api.post<ApiResponse<EpisodeDeletionResult>>(
      `/library/${id}/sonarr/deletions`,
      request
    );
    return data.data!;
  },

  cancelSonarrEpisodeDeletions: async (
    id: string,
    episodeIds: number[]
  ): Promise<{ cancelled: number }> => {
    const { data } = await api.post<ApiResponse<{ cancelled: number }>>(
      `/library/${id}/sonarr/deletions/cancel`,
      { episodeIds }
    );
    return data.data!;
  },

  syncLibrary: async (): Promise<void> => {
    await api.post('/library/sync');
  },

  getSyncStatus: async (): Promise<{ inProgress: boolean }> => {
    const { data } = await api.get<ApiResponse<{ inProgress: boolean }>>('/library/sync/status');
    return data.data!;
  },

  markForDeletion: async (
    id: string,
    options?: {
      gracePeriodDays?: number;
      deletionAction?: string;
      resetOverseerr?: boolean;
    }
  ): Promise<void> => {
    await api.post(`/library/${id}/mark-deletion`, options || {});
  },

  protectItem: async (id: string): Promise<void> => {
    await api.post(`/library/${id}/protect`);
  },

  unprotectItem: async (id: string): Promise<void> => {
    await api.delete(`/library/${id}/protect`);
  },

  bulkMarkForDeletion: async (
    ids: number[],
    options?: {
      gracePeriodDays?: number;
      deletionAction?: string;
      resetOverseerr?: boolean;
    }
  ): Promise<BulkActionResult> => {
    const { data } = await api.post<ApiResponse<BulkActionResult>>('/library/bulk/mark-deletion', {
      ids,
      ...options,
    });
    return data.data!;
  },

  bulkProtect: async (ids: number[], reason?: string): Promise<BulkActionResult> => {
    const { data } = await api.post<ApiResponse<BulkActionResult>>('/library/bulk/protect', {
      ids,
      reason,
    });
    return data.data!;
  },

  // List Plex libraries (used by the rule builder's library targeting and
  // the settings exclusion config). Throws if Plex is not configured.
  getPlexLibraries: async (): Promise<PlexLibrarySummary[]> => {
    const { data } = await api.get<ApiResponse<PlexLibrarySummary[]>>('/library/plex-libraries');
    return data.data || [];
  },
};

// Bulk action result type
export interface BulkActionResult {
  success: Array<{ id: number; title: string }>;
  failed: Array<{ id: number; error: string }>;
  skipped: Array<{ id: number; title: string; reason: string }>;
}

// Rule preview types
export interface RulePreviewResult {
  // v2 preview fields (canonical)
  totalMatches?: number;
  wouldQueue?: number;
  wouldSkipProtected?: number;
  wouldSkipInProgress?: number;
  /** Matches already sitting in the deletion queue — not new work. */
  alreadyPending?: number;
  storageFreedGB?: number;
  samples?: Array<{
    id: number;
    title: string;
    size: number;
    rating: number | null;
    posterUrl?: string | null;
    isProtected?: boolean;
    inProgress?: boolean;
    inProgressFor?: string[];
    reason?: string;
  }>;
  sampleTotal?: number;
  /** The rule uses Disk pressure: matches are shown as if space were low. */
  diskPressure?: boolean;
  /** Whether disk pressure cleanup is turned on, so the rule will ever run. */
  diskPressureEnabled?: boolean;
  // legacy shape retained for template preview callers
  matchCount?: number;
  totalSize?: number;
  totalSizeFormatted?: string;
  sampleItems?: Array<{
    id: number;
    title: string;
    type: string;
    size: number;
    posterUrl?: string;
    lastWatched?: string;
    playCount: number;
    addedAt?: string;
  }>;
  breakdown?: {
    movies: number;
    shows: number;
  };
}

export interface RulePreviewV2Body {
  version: 2;
  root: import('@/types').ConditionNode;
  mediaType?: 'all' | 'movie' | 'show' | 'tv';
  /** Restrict the preview to these Plex library keys. Empty/omitted = all. */
  libraryKeys?: string[];
  /** Page through the matched samples, largest first. */
  sampleOffset?: number;
  sampleLimit?: number;
  /** Leave protected items out of the samples (counts are unaffected). */
  includeProtectedSamples?: boolean;
}

export interface PlexLibrarySummary {
  key: string;
  title: string;
  type: string;
  excluded: boolean;
}

export interface RuleSuggestion {
  id: string;
  name: string;
  description: string;
  icon: string;
  matchCount: number;
  totalSize: number;
  totalSizeFormatted: string;
  conditions: Array<{ field: string; operator: string; value: string | number | boolean }>;
  mediaType: 'all' | 'movie' | 'show';
}

export interface RuleSuggestionsResponse {
  suggestions: RuleSuggestion[];
  libraryStats: {
    totalItems: number;
    movies: number;
    shows: number;
    totalSize: number;
  };
}

// Rules APIs
export interface RuleForecastBody {
  version: 2;
  root: import('@/types').ConditionNode;
  mediaType?: 'all' | 'movie' | 'show' | 'tv';
  libraryKeys?: string[];
  deletionAction?: string;
  ruleId?: number;
}

export interface RuleForecastTotals {
  items: number;
  bytes: number;
  predictableBytes: number;
}

/** Running totals by a number of days from now; 0 is the next scan. */
export interface RuleForecastPoint extends RuleForecastTotals {
  day: number;
}

export interface RuleForecastResult {
  proposed: RuleForecastPoint[];
  saved: RuleForecastPoint[] | null;
}

export const rulesApi = {
  getAll: async (): Promise<Rule[]> => {
    const { data } = await api.get<ApiResponse<Rule[]>>('/rules');
    return data.data || [];
  },

  getById: async (id: string): Promise<Rule> => {
    const { data } = await api.get<ApiResponse<Rule>>(`/rules/${id}`);
    return data.data!;
  },

  create: async (rule: Omit<Rule, 'id' | 'createdAt' | 'updatedAt'>): Promise<Rule> => {
    const { data } = await api.post<ApiResponse<Rule>>('/rules', rule);
    return data.data!;
  },

  update: async (id: string, rule: Partial<Rule>): Promise<Rule> => {
    const { data } = await api.put<ApiResponse<Rule>>(`/rules/${id}`, rule);
    return data.data!;
  },

  delete: async (id: string): Promise<void> => {
    await api.delete(`/rules/${id}`);
  },

  toggle: async (id: string, enabled: boolean): Promise<void> => {
    await api.patch(`/rules/${id}/toggle`, { enabled });
  },

  runRule: async (id: string): Promise<{ matched: number; processed: number }> => {
    const { data } = await api.post<ApiResponse<{ summary: { matched: number; processed: number } }>>(`/rules/${id}/run`);
    return {
      matched: data.data!.summary.matched,
      processed: data.data!.summary.processed,
    };
  },

  // Preview which items would match a rule before saving (v1 flat)
  preview: async (
    conditions: Array<{ field: string; operator: string; value: string | number | boolean }>,
    mediaType?: 'all' | 'movie' | 'show'
  ): Promise<RulePreviewResult> => {
    const { data } = await api.post<ApiResponse<RulePreviewResult>>('/rules/preview', {
      conditions,
      mediaType,
    });
    return data.data!;
  },

  // Preview a v2 condition tree
  previewV2: async (body: RulePreviewV2Body): Promise<RulePreviewResult> => {
    const { data } = await api.post<ApiResponse<RulePreviewResult>>('/rules/preview', body);
    return data.data!;
  },

  // What an episode rule would queue right now
  previewEpisodes: async (body: {
    root?: unknown;
    libraryKeys?: string[];
    episodeOptions: EpisodeRuleOptions;
    deletionAction?: string;
  }): Promise<EpisodeRulePreview> => {
    const { data } = await api.post<ApiResponse<EpisodeRulePreview>>('/rules/preview-episodes', body);
    return data.data!;
  },

  // What the rule being edited would reach over the next 12 months, and the saved version's.
  forecast: async (body: RuleForecastBody): Promise<RuleForecastResult> => {
    const { data } = await api.post<ApiResponse<RuleForecastResult>>('/rules/forecast', body);
    return data.data!;
  },

  // Get smart rule suggestions based on library analysis
  getSuggestions: async (): Promise<RuleSuggestionsResponse> => {
    const { data } = await api.get<ApiResponse<RuleSuggestionsResponse>>('/rules/suggestions');
    return data.data!;
  },
};

// Collection + User APIs (used by rule builder)
export interface CollectionSummary {
  id: number;
  tmdbId: number;
  title: string;
  overview?: string;
  itemCount: number;
  isProtected: boolean;
  protectionReason?: string | null;
  posterUrl?: string | null;
}

export interface CollectionDetail extends CollectionSummary {
  protectedAt?: string | null;
  lastSyncedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CollectionItem {
  id: number;
  title: string;
  type: 'movie' | 'tv';
  year?: number;
  size: number;
  posterUrl?: string;
  status: string;
  isProtected: boolean;
  radarrId?: number;
  tmdbId?: number;
  imdbId?: string;
}

export interface PlexUserSummary {
  id: number;
  username: string;
  isOwner: boolean;
  thumbUrl: string | null;
}

export const collectionsApi = {
  list: async (): Promise<CollectionSummary[]> => {
    const { data } = await api.get<ApiResponse<CollectionSummary[]>>('/collections');
    return data.data || [];
  },

  getById: async (id: number): Promise<CollectionDetail> => {
    const { data } = await api.get<ApiResponse<CollectionDetail>>(`/collections/${id}`);
    if (!data.data) throw new Error(`Collection ${id} not found`);
    return data.data;
  },

  getItems: async (id: number): Promise<CollectionItem[]> => {
    const { data } = await api.get<ApiResponse<CollectionItem[]>>(`/collections/${id}/items`);
    return data.data || [];
  },

  sync: async (): Promise<{ collectionsSynced: number; itemsMatched: number; message: string }> => {
    const { data } = await api.post<ApiResponse<{ collectionsSynced: number; itemsMatched: number }> & { message?: string }>('/collections/sync');
    return {
      collectionsSynced: data.data?.collectionsSynced ?? 0,
      itemsMatched: data.data?.itemsMatched ?? 0,
      message: data.message || `Synced ${data.data?.collectionsSynced ?? 0} collections`,
    };
  },

  setProtection: async (id: number, isProtected: boolean, reason?: string): Promise<CollectionDetail> => {
    const { data } = await api.patch<ApiResponse<CollectionDetail>>(`/collections/${id}/protection`, {
      isProtected,
      reason,
    });
    if (!data.data) throw new Error(`Failed to update protection for collection ${id}`);
    return data.data;
  },

  queueForDeletion: async (id: number, options: {
    deletionAction: string;
    gracePeriodDays?: number;
    resetOverseerr?: boolean;
  }): Promise<{ queued: number; skipped: number; skippedReasons: Record<string, number>; totalSize: number }> => {
    const { data } = await api.post<ApiResponse<{ queued: number; skipped: number; skippedReasons: Record<string, number>; totalSize: number }>>(`/collections/${id}/queue`, options);
    if (!data.data) throw new Error(`Failed to queue collection ${id} for deletion`);
    return data.data;
  },
};

export const usersApi = {
  list: async (): Promise<PlexUserSummary[]> => {
    const { data } = await api.get<ApiResponse<PlexUserSummary[]>>('/users');
    return data.data || [];
  },

  sync: async (): Promise<{ synced: number }> => {
    const { data } = await api.post<ApiResponse<{ synced: number }>>('/users/sync');
    const users = data.data as unknown as Array<unknown> | { synced: number } | undefined;
    // The endpoint returns the user array directly; normalize to { synced: count }
    if (Array.isArray(users)) {
      return { synced: users.length };
    }
    return { synced: 0 };
  },
};

export const requestersApi = {
  list: async (): Promise<string[]> => {
    const { data } = await api.get<ApiResponse<string[]>>('/media/requesters');
    return data.data || [];
  },
};

// Queue APIs
export const queueApi = {
  getAll: async (): Promise<QueueItem[]> => {
    const { data } = await api.get<ApiResponse<QueueItem[]>>('/queue');
    return data.data || [];
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/queue/${id}`);
  },

  process: async (force = false): Promise<{ deleted: number; freedSpace: number }> => {
    const { data } = await api.post<ApiResponse<{ deleted: number; freedSpace: number }>>(`/queue/process${force ? '?force=true' : ''}`);
    return data.data!;
  },

  deleteNow: async (id: string): Promise<{
    id: number;
    title: string;
    deletionAction: string;
    fileSizeFreed: number;
    overseerrReset?: boolean;
  }> => {
    const { data } = await api.post<ApiResponse<{
      id: number;
      title: string;
      deletionAction: string;
      fileSizeFreed: number;
      overseerrReset?: boolean;
    }>>(`/queue/${id}/delete-now`);
    return data.data!;
  },
};

// History APIs
export const historyApi = {
  getAll: async (filters: HistoryFilters): Promise<HistoryResponse> => {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    params.append('page', String(filters.page));
    params.append('limit', String(filters.limit));
    params.append('dateRange', filters.dateRange);

    const { data } = await api.get<ApiResponse<HistoryResponse>>(`/history?${params}`);
    return data.data!;
  },

  exportCsv: async (): Promise<Blob> => {
    const { data } = await api.get('/history/export', {
      responseType: 'blob',
    });
    return data;
  },
};

// Storage (Unraid or Sonarr/Radarr)
export const storageApi = {
  getStats: async (): Promise<StorageStats> => {
    const { data } = await api.get<ApiResponse<StorageStats>>('/storage/stats');
    return data.data!;
  },
  setSource: async (source: 'auto' | StorageSource): Promise<StorageStats> => {
    const { data } = await api.put<ApiResponse<StorageStats>>('/storage/source', { source });
    return data.data!;
  },
};

// Forecast API
export const forecastApi = {
  get: async (fresh = false): Promise<ForecastResult> => {
    const { data } = await api.get<ApiResponse<ForecastResult>>('/forecast', { params: fresh ? { fresh: 1 } : {} });
    return data.data!;
  },
};

// Activity APIs
export const activityApi = {
  getItemActivity: async (itemId: string): Promise<ActivityLogEntry[]> => {
    const { data } = await api.get<ApiResponse<ActivityLogEntry[]>>(`/activity/item/${itemId}`);
    return (data.data || []).map(normalizeActivityEntry);
  },

  getLog: async (filters: ActivityFilters): Promise<ActivityLogResponse> => {
    const params = new URLSearchParams();
    params.append('page', String(filters.page));
    params.append('limit', String(filters.limit));
    params.append('dateRange', filters.dateRange);
    if (filters.search) params.append('search', filters.search);
    if (filters.eventTypes?.length) params.append('eventTypes', filters.eventTypes.join(','));
    if (filters.actorTypes?.length) params.append('actorTypes', filters.actorTypes.join(','));

    const { data } = await api.get<ApiResponse<ActivityLogResponse>>(`/activity?${params}`);
    const result = data.data!;
    return { ...result, items: result.items.map(normalizeActivityEntry) };
  },
};

// Health APIs
export const healthApi = {
  getStatus: async (): Promise<SystemHealthResponse> => {
    const { data } = await api.get<ApiResponse<SystemHealthResponse>>('/health/status');
    return data.data!;
  },
};

// Scan APIs
export const scanApi = {
  getCadence: async (days = 14): Promise<ScanCadenceRun[]> => {
    const { data } = await api.get<ApiResponse<ScanCadenceRun[]>>(`/scan/cadence?days=${days}`);
    return data.data ?? [];
  },

  trigger: async (): Promise<void> => {
    await api.post('/scan/trigger');
  },

  getStatus: async (): Promise<{ isRunning: boolean }> => {
    const { data } = await api.get<ApiResponse<{ isRunning: boolean }>>('/scan/status');
    return data.data ?? { isRunning: false };
  },
};

// API Key types
export interface ApiKeyInfo {
  /** Only right after making a new one. It can't be read back later. */
  apiKey?: string;
  /** The end of the key in use, to tell which one it is. */
  lastFour?: string | null;
  /** Set by PRUNERR_API_KEY, so it can't be regenerated from the UI. */
  fromEnv?: boolean;
}

// API Key APIs
export const apiKeyApi = {
  get: async (): Promise<ApiKeyInfo> => {
    const { data } = await api.get<ApiResponse<ApiKeyInfo>>('/settings/api-key');
    if (!data.data) throw new Error('Failed to get API key');
    return data.data;
  },

  regenerate: async (): Promise<ApiKeyInfo> => {
    const { data } = await api.post<ApiResponse<ApiKeyInfo>>('/settings/api-key/regenerate');
    if (!data.data) throw new Error('Failed to regenerate API key');
    return data.data;
  },
};

/**
 * Anonymous install-count telemetry. The full payload Prunerr sends is the
 * install ID and the version — `TelemetryState` reports both so the UI can
 * show the user exactly what leaves their machine.
 */
export interface TelemetryState {
  enabled: boolean;
  lockedByEnv: boolean;
  noticeSeen: boolean;
  installId: string | null;
  version: string;
  endpoint: string;
  lastPingAt: string | null;
}

export const telemetryApi = {
  get: async (): Promise<TelemetryState> => {
    const { data } = await api.get<ApiResponse<TelemetryState>>('/settings/telemetry');
    if (!data.data) throw new Error('Failed to get telemetry state');
    return data.data;
  },

  update: async (body: { enabled?: boolean; noticeSeen?: boolean }): Promise<TelemetryState> => {
    const { data } = await api.put<ApiResponse<TelemetryState>>('/settings/telemetry', body);
    if (!data.data) throw new Error('Failed to update telemetry state');
    return data.data;
  },
};

// Announcements API
//
// The "What's new" panel. Items come from a remote feed governed by the
// telemetry toggle; the server fetches and caches it so the client never
// talks to the feed itself.
export type AnnouncementType = 'announcement' | 'feature' | 'improvement' | 'fix' | 'feedback';

export interface AnnouncementItem {
  id: string;
  type: AnnouncementType;
  title: string;
  body: string;
  publishedAt: string;
  imageUrl?: string;
  link?: { url: string; label?: string };
  pinned?: boolean;
}

export interface AnnouncementsState {
  version: string;
  items: AnnouncementItem[];
  remote: {
    enabled: boolean;
    lockedByEnv: boolean;
    endpoint: string;
    lastFetchedAt: string | null;
    lastError: string | null;
  };
}

export const announcementsApi = {
  get: async (): Promise<AnnouncementsState> => {
    const { data } = await api.get<ApiResponse<AnnouncementsState>>('/announcements');
    if (!data.data) throw new Error('Failed to get announcements');
    return data.data;
  },

  refresh: async (): Promise<AnnouncementsState> => {
    const { data } = await api.post<ApiResponse<AnnouncementsState>>('/announcements/refresh');
    if (!data.data) throw new Error('Failed to refresh announcements');
    return data.data;
  },
};

// Settings APIs
export const settingsApi = {
  get: async (): Promise<Settings> => {
    const { data } = await api.get<ApiResponse<Settings>>('/settings');
    return data.data!;
  },

  save: async (settings: Settings): Promise<Settings> => {
    const { data } = await api.put<ApiResponse<Settings>>('/settings', settings);
    return data.data!;
  },

  testConnection: async (
    service: string,
    /** `instanceId` names an additional Sonarr/Radarr instance, whose saved key may be masked here. */
    config: ServiceConnection & { instanceId?: string }
  ): Promise<{ success: boolean; message: string }> => {
    const { data } = await api.post<ApiResponse<{ success: boolean; message: string }>>(
      `/settings/test/${service}`,
      config
    );
    return data.data!;
  },
};

// Webhook APIs
export const webhooksApi = {
  test: async (body: { id?: string; url: string; secret?: string; headers?: WebhookHeader[]; event?: string }): Promise<{ status?: number }> => {
    const { data } = await api.post<ApiResponse<{ status?: number }> & { message?: string }>(
      '/webhooks/test',
      body
    );
    return data.data ?? {};
  },
};

export default api;
