import { describe, it, expect } from 'vitest';
import { isServiceConnectionKey } from '../serviceSettingKeys';

describe('isServiceConnectionKey', () => {
  it('counts Jellyfin and Emby connection keys, which share the jellyfin_ prefix', () => {
    expect(isServiceConnectionKey('jellyfin_url')).toBe(true);
    expect(isServiceConnectionKey('jellyfin_apiKey')).toBe(true);
  });

  it('counts a change of media server backend', () => {
    expect(isServiceConnectionKey('media_server_type')).toBe(true);
  });

  it('still counts the services it always did', () => {
    for (const key of ['plex_url', 'plex_token', 'tautulli_apiKey', 'overseerr_url', 'sonarr_apiKey', 'radarr_url', 'sonarr_name', 'radarr_instances']) {
      expect(isServiceConnectionKey(key)).toBe(true);
    }
  });

  it('ignores settings that do not touch a connection', () => {
    for (const key of ['schedule_time', 'display_dateFormat', 'jellyfin_libraries', 'notifications_discordWebhook']) {
      expect(isServiceConnectionKey(key)).toBe(false);
    }
  });
});
