/**
 * Whether saving this setting changes how Prunerr reaches another service, so
 * the cached clients have to be dropped and rebuilt.
 *
 * Jellyfin and Emby share the `jellyfin_*` keys, and `media_server_type` picks
 * which backend those (or the Plex keys) belong to. Leaving either out meant a
 * Jellyfin or Emby install kept using its old connection until a restart.
 */
export function isServiceConnectionKey(key: string): boolean {
  return (
    /^(plex|jellyfin|tautulli|tracearr|sonarr|radarr|overseerr)_(url|apiKey|token|api_key)$/.test(key) ||
    /^(sonarr|radarr)_(name|instances)$/.test(key) ||
    key === 'media_server_type'
  );
}
