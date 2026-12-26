import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  dashboardApi,
  libraryApi,
  rulesApi,
  queueApi,
  historyApi,
  settingsApi,
  storageApi,
  forecastApi,
  activityApi,
  healthApi,
  scanApi,
  webhooksApi,
  telemetryApi,
  announcementsApi,
} from '@/services/api';
import { mediaServerName } from '@/lib/mediaServer';
import type {
  WebhookHeader,
  EpisodeDeletionRequest,
  LibraryFilters,
  HistoryFilters,
  ActivityFilters,
  Rule,
  Settings,
  ServiceConnection,
} from '@/types';

// Query Keys
export const queryKeys = {
  stats: ['stats'] as const,
  storageHistory: (days: number) => ['stats', 'storage-history', days] as const,
  recentActivity: ['activity', 'recent'] as const,
  upcomingDeletions: ['queue', 'upcoming'] as const,
  recommendations: (limit: number, unwatchedDays: number) => ['recommendations', limit, unwatchedDays] as const,
  library: (filters: LibraryFilters) => ['library', filters] as const,
  libraryItem: (id: string) => ['library', id] as const,
  sonarrDetail: (id: string) => ['library', id, 'sonarr'] as const,
  rules: ['rules'] as const,
  rule: (id: string) => ['rules', id] as const,
  queue: ['queue'] as const,
  history: (filters: HistoryFilters) => ['history', filters] as const,
  activityLog: (filters: ActivityFilters) => ['activity', 'log', filters] as const,
  settings: ['settings'] as const,
  storageStats: ['storage', 'stats'] as const,
  forecast: ['forecast'] as const,
  healthStatus: ['health', 'status'] as const,
  scanCadence: (days: number) => ['scan', 'cadence', days] as const,
};

// Dashboard Hooks
export function useStats() {
  return useQuery({
    queryKey: queryKeys.stats,
    queryFn: dashboardApi.getStats,
  });
}

export function useRecentActivity() {
  return useQuery({
    queryKey: queryKeys.recentActivity,
    queryFn: dashboardApi.getRecentActivity,
    refetchInterval: 60000, // Refresh every 60 seconds
  });
}

export function useUpcomingDeletions() {
  return useQuery({
    queryKey: queryKeys.upcomingDeletions,
    queryFn: dashboardApi.getUpcomingDeletions,
  });
}

export function useStorageHistory(days = 30) {
  return useQuery({
    queryKey: queryKeys.storageHistory(days),
    queryFn: () => dashboardApi.getStorageHistory(days),
  });
}

export function useRecommendations(limit = 10, unwatchedDays = 90) {
  return useQuery({
    queryKey: queryKeys.recommendations(limit, unwatchedDays),
    queryFn: () => dashboardApi.getRecommendations(limit, unwatchedDays),
  });
}

// Library Hooks
export function useLibrary(filters: LibraryFilters) {
  return useQuery({
    queryKey: queryKeys.library(filters),
    queryFn: () => libraryApi.getItems(filters),
    placeholderData: (previousData) => previousData, // Keep showing old data while fetching
  });
}

export function useLibraryItem(id: string) {
  return useQuery({
    queryKey: queryKeys.libraryItem(id),
    queryFn: () => libraryApi.getItem(id),
    enabled: !!id,
  });
}

/**
 * Live Sonarr season/episode breakdown for a show. Hits Sonarr on every fetch,
 * so it is only enabled on the detail view of a TV item and refreshes on a
 * slow cadence to keep download progress moving without hammering Sonarr.
 */
/** Media server plays of an item, for the activity timeline. */
export function useItemPlays(id: string) {
  return useQuery({
    queryKey: ['library', id, 'plays'] as const,
    queryFn: () => libraryApi.getPlays(id),
    enabled: !!id,
    staleTime: 60_000,
  });
}

export function useSonarrDetail(id: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.sonarrDetail(id),
    queryFn: () => libraryApi.getSonarrDetail(id),
    enabled: !!id && enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

/**
 * Queue or immediately delete episodes/seasons of a show. Touches the Sonarr
 * panel, the deletion queue and library totals, so all three are invalidated.
 */
export function useDeleteSonarrEpisodes(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (request: EpisodeDeletionRequest) => libraryApi.deleteSonarrEpisodes(id, request),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.sonarrDetail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.libraryItem(id) });
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      queryClient.invalidateQueries({ queryKey: ['activity', 'item', id] });
    },
  });
}

export function useCancelSonarrEpisodeDeletions(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (episodeIds: number[]) => libraryApi.cancelSonarrEpisodeDeletions(id, episodeIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.sonarrDetail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: ['activity', 'item', id] });
    },
  });
}

export function useSyncLibrary() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: libraryApi.syncLibrary,
    onSuccess: () => {
      // Invalidate immediately - the status polling will handle refetching when sync completes
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useSyncStatus(enabled: boolean) {
  return useQuery({
    queryKey: ['library', 'sync', 'status'],
    queryFn: libraryApi.getSyncStatus,
    enabled,
    refetchInterval: enabled ? 2000 : false, // Poll every 2 seconds when enabled
  });
}

export function useMarkForDeletion() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      options,
    }: {
      id: string;
      options?: {
        gracePeriodDays?: number;
        deletionAction?: string;
        resetOverseerr?: boolean;
      };
    }) => libraryApi.markForDeletion(id, options),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useProtectItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: libraryApi.protectItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
}

export function useUnprotectItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: libraryApi.unprotectItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
}

export function useBulkMarkForDeletion() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      ids,
      options,
    }: {
      ids: number[];
      options?: {
        gracePeriodDays?: number;
        deletionAction?: string;
        resetOverseerr?: boolean;
      };
    }) => libraryApi.bulkMarkForDeletion(ids, options),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useBulkProtect() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ ids, reason }: { ids: number[]; reason?: string }) =>
      libraryApi.bulkProtect(ids, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
}

// Rules Hooks
export function useRules() {
  return useQuery({
    queryKey: queryKeys.rules,
    queryFn: rulesApi.getAll,
  });
}

export function useRule(id: string) {
  return useQuery({
    queryKey: queryKeys.rule(id),
    queryFn: () => rulesApi.getById(id),
    enabled: !!id,
  });
}

export function useCreateRule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (rule: Omit<Rule, 'id' | 'createdAt' | 'updatedAt'>) =>
      rulesApi.create(rule),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rules });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useUpdateRule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...rule }: { id: string } & Partial<Rule>) =>
      rulesApi.update(id, rule),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rules });
    },
  });
}

export function useDeleteRule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: rulesApi.delete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rules });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useToggleRule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ ruleId, enabled }: { ruleId: string; enabled: boolean }) =>
      rulesApi.toggle(ruleId, enabled),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rules });
    },
  });
}

export function useRunRule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ruleId: string) => rulesApi.runRule(ruleId),
    onSuccess: () => {
      // Invalidate library and queue data since items may have been added to queue
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

// Queue Hooks
export function useDeletionQueue() {
  return useQuery({
    queryKey: queryKeys.queue,
    queryFn: queueApi.getAll,
  });
}

export function useRemoveFromQueue() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: queueApi.remove,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useProcessQueue() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (force?: boolean) => queueApi.process(force),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useDeleteNow() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: queueApi.deleteNow,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.queue });
      queryClient.invalidateQueries({ queryKey: ['library'] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

// History Hooks
export function useDeletionHistory(filters: HistoryFilters) {
  return useQuery({
    queryKey: queryKeys.history(filters),
    queryFn: () => historyApi.getAll(filters),
  });
}

// Activity Log Hooks
export function useActivityLog(filters: ActivityFilters) {
  return useQuery({
    queryKey: queryKeys.activityLog(filters),
    queryFn: () => activityApi.getLog(filters),
  });
}

export function useItemActivity(itemId: string) {
  return useQuery({
    queryKey: ['activity', 'item', itemId] as const,
    queryFn: () => activityApi.getItemActivity(itemId),
    enabled: !!itemId,
  });
}

// Settings Hooks
export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: settingsApi.get,
  });
}

/** Display name of the configured media server (Plex, Jellyfin or Emby). */
export function useMediaServerName(): string {
  const { data: settings } = useSettings();
  return mediaServerName(settings?.mediaServerType);
}

export function useSaveSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (settings: Settings) => settingsApi.save(settings),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings });
    },
  });
}

export function useTestWebhook() {
  return useMutation({
    mutationFn: (body: { id?: string; url: string; secret?: string; headers?: WebhookHeader[]; event?: string }) => webhooksApi.test(body),
  });
}

export function useTestConnection() {
  return useMutation({
    mutationFn: ({
      service,
      config,
    }: {
      service: string;
      config: ServiceConnection;
    }) => settingsApi.testConnection(service, config),
  });
}

export function useImportSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { version: number; exportedAt: string; settings: Record<string, string> }) => {
      const response = await fetch('/api/settings/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to import settings');
      }
      return response.json() as Promise<{ data?: { keysNeeded?: string[] } }>;
    },
    onSuccess: () => {
      // Invalidate settings to reload with new values
      queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });
}

// Storage Hooks (Unraid or Sonarr/Radarr)
export function useStorageStats() {
  return useQuery({
    queryKey: queryKeys.storageStats,
    queryFn: storageApi.getStats,
    refetchInterval: 60000, // Refresh every minute
    retry: false, // Don't retry if nothing is connected
  });
}

/**
 * When current rules will reach each item, out to five years. Asked again
 * every time the page opens: the server keeps its own copy and drops it when
 * anything changes, so a rule just edited shows straight away.
 */
export function useForecast() {
  return useQuery({
    queryKey: queryKeys.forecast,
    queryFn: () => forecastApi.get(),
    staleTime: 60_000,
    refetchOnMount: 'always',
  });
}

/** Switch where storage comes from; every storage view updates at once. */
export function useSetStorageSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: storageApi.setSource,
    onSuccess: (stats) => {
      queryClient.setQueryData(queryKeys.storageStats, stats);
      // Disk-pressure readings on the dashboard follow the source too.
      queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

// Health Hooks
export function useHealthStatus() {
  return useQuery({
    queryKey: queryKeys.healthStatus,
    queryFn: healthApi.getStatus,
    refetchInterval: 120000, // Poll every 2 minutes
    refetchIntervalInBackground: false, // Stop polling when tab not visible
    staleTime: 60000, // Consider stale after 60 seconds
    retry: 1, // Only retry once on failure
  });
}

// Scan cadence (Schedule card ribbon)
export function useScanCadence(days = 14) {
  return useQuery({
    queryKey: queryKeys.scanCadence(days),
    queryFn: () => scanApi.getCadence(days),
    refetchInterval: 120000, // Keep in step with the health-status poll
    refetchIntervalInBackground: false,
    staleTime: 60000,
    retry: 1,
  });
}

// Poll scan status — only while `enabled` (i.e. a scan we kicked off is running)
export function useScanStatus(enabled: boolean) {
  return useQuery({
    queryKey: ['scan', 'status'] as const,
    queryFn: scanApi.getStatus,
    enabled,
    refetchInterval: enabled ? 2000 : false,
  });
}

// Trigger a manual scan (POST /api/scan/trigger)
export function useTriggerScan() {
  return useMutation({
    mutationFn: scanApi.trigger,
  });
}

// Telemetry Hooks
export function useTelemetry() {
  return useQuery({
    queryKey: ['telemetry'],
    queryFn: telemetryApi.get,
    // A first-run notice that flickers in on every refetch would be worse than
    // no notice at all.
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useUpdateTelemetry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { enabled?: boolean; noticeSeen?: boolean }) => telemetryApi.update(body),
    onSuccess: (state) => {
      queryClient.setQueryData(['telemetry'], state);
    },
  });
}

// Announcements Hooks
export function useAnnouncements() {
  return useQuery({
    queryKey: ['announcements'],
    queryFn: announcementsApi.get,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useRefreshAnnouncements() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: announcementsApi.refresh,
    onSuccess: (state) => {
      queryClient.setQueryData(['announcements'], state);
    },
  });
}

// Version Hook
export function useVersion() {
  return useQuery({
    queryKey: ['version'],
    queryFn: async () => {
      const response = await fetch('/api/health/version');
      const data = await response.json();
      return data.version as string;
    },
    staleTime: Infinity, // Version doesn't change during runtime
    retry: false,
  });
}
