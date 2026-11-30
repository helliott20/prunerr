import type { QueueItem } from '@/types';
import { getDaysUntil } from '@/lib/utils';

/** Which kind of queued item to show. Episodes are queued on their own. */
export type QueueTypeFilter = 'all' | 'movie' | 'tv' | 'episode';
/** Ready = past its grace period; waiting = still counting down. */
export type QueueStatusFilter = 'all' | 'ready' | 'waiting';
export type QueueSortField = 'daysLeft' | 'size' | 'queuedAt' | 'title' | 'rule';
export type SortOrder = 'asc' | 'desc';

/** Rule filter value for items queued by hand (no matching rule). */
export const MANUAL_RULE = 'manual';

export interface QueueFilters {
  search: string;
  type: QueueTypeFilter;
  status: QueueStatusFilter;
  /** 'all', MANUAL_RULE, or a rule id. */
  rule: string;
  sortBy: QueueSortField;
  sortOrder: SortOrder;
}

export const DEFAULT_QUEUE_FILTERS: QueueFilters = {
  search: '',
  type: 'all',
  status: 'all',
  rule: 'all',
  sortBy: 'daysLeft',
  sortOrder: 'asc',
};

/** The order a column reads best in when first picked. */
export const DEFAULT_SORT_ORDER: Record<QueueSortField, SortOrder> = {
  daysLeft: 'asc',
  size: 'desc',
  queuedAt: 'desc',
  title: 'asc',
  rule: 'asc',
};

export function queueDaysLeft(item: QueueItem): number {
  return item.daysRemaining ?? getDaysUntil(item.deleteAt);
}

function itemType(item: QueueItem): Exclude<QueueTypeFilter, 'all'> {
  if (item.kind === 'episode' || (item.type as string) === 'episode') return 'episode';
  return item.type === 'movie' ? 'movie' : 'tv';
}

/** True when any filter (not the sort) narrows the list. */
export function hasActiveQueueFilters(f: QueueFilters): boolean {
  return f.search.trim() !== '' || f.type !== 'all' || f.status !== 'all' || f.rule !== 'all';
}

/** Distinct rules in the queue, by name, for the rule filter. */
export function queueRuleOptions(items: ReadonlyArray<QueueItem>): Array<{ id: string; name: string; count: number }> {
  const byId = new Map<string, { id: string; name: string; count: number }>();
  for (const item of items) {
    if (!item.ruleId || !item.matchedRule) continue;
    const entry = byId.get(item.ruleId) ?? { id: item.ruleId, name: item.matchedRule, count: 0 };
    entry.count++;
    byId.set(item.ruleId, entry);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function compare(a: QueueItem, b: QueueItem, field: QueueSortField): number {
  switch (field) {
    case 'daysLeft':
      return queueDaysLeft(a) - queueDaysLeft(b) || new Date(a.deleteAt).getTime() - new Date(b.deleteAt).getTime();
    case 'size':
      return a.size - b.size;
    case 'queuedAt':
      return new Date(a.queuedAt).getTime() - new Date(b.queuedAt).getTime();
    case 'title':
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    case 'rule':
      // Manual items (no rule) sort after named rules in ascending order.
      if (!a.matchedRule && !b.matchedRule) return 0;
      if (!a.matchedRule) return 1;
      if (!b.matchedRule) return -1;
      return a.matchedRule.localeCompare(b.matchedRule, undefined, { sensitivity: 'base' });
  }
}

/** Filter and sort the queue. Never mutates the input. */
export function applyQueueFilters(items: ReadonlyArray<QueueItem>, f: QueueFilters): QueueItem[] {
  const q = f.search.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (q && !item.title.toLowerCase().includes(q) && !(item.matchedRule ?? '').toLowerCase().includes(q)) {
      return false;
    }
    if (f.type !== 'all' && itemType(item) !== f.type) return false;
    if (f.status !== 'all') {
      const ready = queueDaysLeft(item) <= 0;
      if (f.status === 'ready' ? !ready : ready) return false;
    }
    if (f.rule === MANUAL_RULE) {
      if (item.ruleId) return false;
    } else if (f.rule !== 'all' && item.ruleId !== f.rule) {
      return false;
    }
    return true;
  });

  const dir = f.sortOrder === 'asc' ? 1 : -1;
  return filtered.sort((a, b) => {
    const primary = compare(a, b, f.sortBy);
    // Keep "manual last" for the rule column whichever way it is sorted.
    if (f.sortBy === 'rule' && (!a.matchedRule || !b.matchedRule)) {
      return primary || a.title.localeCompare(b.title);
    }
    return primary * dir || a.title.localeCompare(b.title);
  });
}
