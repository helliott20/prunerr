import { describe, it, expect } from 'vitest';

import {
  applyQueueFilters,
  DEFAULT_QUEUE_FILTERS,
  hasActiveQueueFilters,
  MANUAL_RULE,
  queueRuleOptions,
  type QueueFilters,
} from '../queueFilters';
import type { QueueItem } from '@/types';

function item(overrides: Partial<QueueItem> & { id: string }): QueueItem {
  return {
    mediaItemId: overrides.id,
    title: `Item ${overrides.id}`,
    type: 'movie',
    size: 1_000,
    queuedAt: '2026-11-01T00:00:00Z',
    deleteAt: '2026-12-10T00:00:00Z',
    daysRemaining: 10,
    deletionAction: 'unmonitor_and_delete',
    deletionActionLabel: 'Unmonitor and delete',
    resetOverseerr: false,
    ...overrides,
  } as QueueItem;
}

const queue: QueueItem[] = [
  item({ id: '1', title: 'Alien', type: 'movie', size: 5_000, daysRemaining: 0, queuedAt: '2026-11-03T00:00:00Z', matchedRule: 'Old movies', ruleId: '7' }),
  item({ id: '2', title: 'Breaking Bad', type: 'tv', size: 50_000, daysRemaining: 12, queuedAt: '2026-11-01T00:00:00Z', matchedRule: 'Ended shows', ruleId: '9' }),
  item({ id: 'ep-3', kind: 'episode', title: 'Lost S01E01', type: 'episode' as QueueItem['type'], size: 800, daysRemaining: 3, queuedAt: '2026-11-05T00:00:00Z' }),
  item({ id: '4', title: 'Cars', type: 'movie', size: 2_000, daysRemaining: 5, queuedAt: '2026-11-02T00:00:00Z' }),
];

const f = (overrides: Partial<QueueFilters>): QueueFilters => ({ ...DEFAULT_QUEUE_FILTERS, ...overrides });
const ids = (items: QueueItem[]) => items.map((i) => i.id);

describe('applyQueueFilters', () => {
  it('sorts by days left, soonest first, by default', () => {
    expect(ids(applyQueueFilters(queue, DEFAULT_QUEUE_FILTERS))).toEqual(['1', 'ep-3', '4', '2']);
  });

  it('searches titles and rule names, ignoring case', () => {
    expect(ids(applyQueueFilters(queue, f({ search: 'bad' })))).toEqual(['2']);
    expect(ids(applyQueueFilters(queue, f({ search: 'OLD MOV' })))).toEqual(['1']);
  });

  it('filters by type, with episodes as their own type', () => {
    expect(ids(applyQueueFilters(queue, f({ type: 'movie' })))).toEqual(['1', '4']);
    expect(ids(applyQueueFilters(queue, f({ type: 'tv' })))).toEqual(['2']);
    expect(ids(applyQueueFilters(queue, f({ type: 'episode' })))).toEqual(['ep-3']);
  });

  it('filters ready vs still waiting', () => {
    expect(ids(applyQueueFilters(queue, f({ status: 'ready' })))).toEqual(['1']);
    expect(ids(applyQueueFilters(queue, f({ status: 'waiting' })))).toEqual(['ep-3', '4', '2']);
  });

  it('filters by rule, or by items queued by hand', () => {
    expect(ids(applyQueueFilters(queue, f({ rule: '9' })))).toEqual(['2']);
    expect(ids(applyQueueFilters(queue, f({ rule: MANUAL_RULE })))).toEqual(['ep-3', '4']);
  });

  it('sorts by size, queued date and title in both directions', () => {
    expect(ids(applyQueueFilters(queue, f({ sortBy: 'size', sortOrder: 'desc' })))).toEqual(['2', '1', '4', 'ep-3']);
    expect(ids(applyQueueFilters(queue, f({ sortBy: 'queuedAt', sortOrder: 'asc' })))).toEqual(['2', '4', '1', 'ep-3']);
    expect(ids(applyQueueFilters(queue, f({ sortBy: 'title', sortOrder: 'desc' })))).toEqual(['ep-3', '4', '2', '1']);
  });

  it('keeps hand-queued items after named rules whichever way rules are sorted', () => {
    expect(ids(applyQueueFilters(queue, f({ sortBy: 'rule', sortOrder: 'asc' })))).toEqual(['2', '1', '4', 'ep-3']);
    expect(ids(applyQueueFilters(queue, f({ sortBy: 'rule', sortOrder: 'desc' })))).toEqual(['1', '2', '4', 'ep-3']);
  });

  it('does not mutate the input', () => {
    const copy = [...queue];
    applyQueueFilters(queue, f({ sortBy: 'size' }));
    expect(queue).toEqual(copy);
  });
});

describe('queueRuleOptions', () => {
  it('lists each rule once, by name, with counts', () => {
    expect(queueRuleOptions([...queue, queue[0]])).toEqual([
      { id: '9', name: 'Ended shows', count: 1 },
      { id: '7', name: 'Old movies', count: 2 },
    ]);
  });
});

describe('hasActiveQueueFilters', () => {
  it('ignores sorting', () => {
    expect(hasActiveQueueFilters(f({ sortBy: 'size' }))).toBe(false);
    expect(hasActiveQueueFilters(f({ search: '  ' }))).toBe(false);
    expect(hasActiveQueueFilters(f({ rule: MANUAL_RULE }))).toBe(true);
  });
});
