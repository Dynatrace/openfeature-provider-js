export const DEFAULT_FLUSH_INTERVAL_MS = 30_000;
export const MIN_FLUSH_INTERVAL_MS = 5_000;
export const MAX_FLUSH_INTERVAL_MS = 300_000;

/** Returns the flush interval if it's within bounds, otherwise the default. */
export function resolveFlushIntervalMs(
  intervalMs: number | undefined,
  onInvalid?: (intervalMs: number) => void,
): number {
  if (intervalMs === undefined) return DEFAULT_FLUSH_INTERVAL_MS;
  // NaN fails both comparisons
  if (intervalMs >= MIN_FLUSH_INTERVAL_MS && intervalMs <= MAX_FLUSH_INTERVAL_MS) return intervalMs;
  onInvalid?.(intervalMs);
  return DEFAULT_FLUSH_INTERVAL_MS;
}
