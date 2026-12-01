import { useEffect, useState } from 'react';

/** `value`, once it has stopped changing for `delay` ms. */
export function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * `active`, held true for at least `minMs` once it turns on, so a busy
 * indicator that would only flash for a frame plays long enough to read.
 */
export function useMinimumDuration(active: boolean, minMs: number): boolean {
  const [prevActive, setPrevActive] = useState(active);
  const [minElapsed, setMinElapsed] = useState(!active);
  // Turning on restarts the minimum (adjusting state during render, not in an effect).
  if (active !== prevActive) {
    setPrevActive(active);
    if (active) setMinElapsed(false);
  }

  useEffect(() => {
    if (minElapsed) return;
    const timer = setTimeout(() => setMinElapsed(true), minMs);
    return () => clearTimeout(timer);
  }, [minElapsed, minMs]);

  return active || !minElapsed;
}
