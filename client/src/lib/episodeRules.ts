import type { EpisodeRuleOptions } from '@/types';

export const DEFAULT_EPISODE_OPTIONS: EpisodeRuleOptions = {
  watchedBy: 'anyone',
  users: [],
  daysSinceWatched: 30,
  wholeSeasons: false,
};

/** The episode rule can be saved: "everyone I pick" needs at least one name. */
export function episodeOptionsValid(options: EpisodeRuleOptions): boolean {
  return options.watchedBy === 'anyone' || options.users.length > 0;
}
