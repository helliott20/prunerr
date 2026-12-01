import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMinimumDuration } from '../useDebounce';

describe('useMinimumDuration', () => {
  afterEach(() => vi.useRealTimers());

  it('stays on for the minimum time after a blip', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ on }) => useMinimumDuration(on, 450), { initialProps: { on: false } });
    expect(result.current).toBe(false);
    rerender({ on: true });
    rerender({ on: false });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(449));
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(false);
  });

  it('follows the flag when it is on longer than the minimum', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ on }) => useMinimumDuration(on, 450), { initialProps: { on: true } });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(true);
    rerender({ on: false });
    expect(result.current).toBe(false);
  });
});
