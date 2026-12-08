import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FLUSH_INTERVAL_MS,
  MAX_FLUSH_INTERVAL_MS,
  MIN_FLUSH_INTERVAL_MS,
  resolveFlushIntervalMs,
} from './flushInterval.js';

describe('resolveFlushIntervalMs', () => {
  it.each([MIN_FLUSH_INTERVAL_MS, 60_000, MAX_FLUSH_INTERVAL_MS])('keeps %d', (intervalMs) => {
    expect(resolveFlushIntervalMs(intervalMs)).toBe(intervalMs);
  });

  it('uses the default when unset', () => {
    expect(resolveFlushIntervalMs(undefined)).toBe(DEFAULT_FLUSH_INTERVAL_MS);
  });

  it.each([-1, 0, MIN_FLUSH_INTERVAL_MS - 1, MAX_FLUSH_INTERVAL_MS + 1, Infinity, NaN])(
    'falls back to the default for %d',
    (intervalMs) => {
      const onInvalid = vi.fn();
      expect(resolveFlushIntervalMs(intervalMs, onInvalid)).toBe(DEFAULT_FLUSH_INTERVAL_MS);
      expect(onInvalid).toHaveBeenCalledWith(intervalMs);
    },
  );
});
