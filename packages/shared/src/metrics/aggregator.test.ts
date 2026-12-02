import { describe, it, expect } from 'vitest';
import { MetricsAggregator } from './aggregator';

describe('MetricsAggregator', () => {
  it('records and drains evaluations', () => {
    const agg = new MetricsAggregator();
    agg.setVersion('v1');
    agg.record('flag-a', 'on', 'TARGETING_MATCH', '', 1_700_000_000);
    const batch = agg.drain();
    expect(batch.version).toBe('v1');
    expect(batch.isEmpty()).toBe(false);
    expect(batch.evaluations.get('flag-a')?.length).toBe(1);
  });

  it('drops evaluations until a config version is set when gating', () => {
    const agg = new MetricsAggregator({ gateOnVersion: true });
    agg.record('flag-a', 'on', 'TARGETING_MATCH', '', 1_700_000_000);
    expect(agg.flagCount()).toBe(0);
    agg.setVersion('v1');
    agg.record('flag-a', 'on', 'TARGETING_MATCH', '', 1_700_000_000, 'v1');
    expect(agg.flagCount()).toBe(1);
  });

  it('keys evaluations by flag version regardless of the set version', () => {
    const agg = new MetricsAggregator({ gateOnVersion: true });
    agg.setVersion('1741780900');
    agg.record('flag-a', 'on', 'STATIC', '', 1_700_000_000, '1741780800');
    agg.record('flag-a', 'on', 'STATIC', '', 1_700_000_000, '1741780900');
    agg.record('flag-a', 'on', 'STATIC', '', 1_700_000_000, '1741780900');
    agg.record('flag-a', 'on', 'STATIC', '', 1_700_000_000, null);

    const batch = agg.drain();
    // no evaluation is dropped for differing from the set version
    const counts = batch.evaluations.get('flag-a')?.map(({ key, count }) => [key.version, count]);
    expect(counts).toEqual(
      expect.arrayContaining([
        ['1741780800', 1],
        ['1741780900', 2],
        [null, 1],
      ]),
    );
    expect(counts).toHaveLength(3);
    expect(batch.version).toBe('1741780900');
  });

  it('enforces maxDistinctFlags hard cap', () => {
    const agg = new MetricsAggregator({ gateOnVersion: false, maxDistinctFlags: 1 });
    agg.record('flag-a', 'on', 'STATIC', '', 1_700_000_000);
    agg.record('flag-b', 'off', 'STATIC', '', 1_700_000_000);
    expect(agg.flagCount()).toBe(1);
  });

  it('clears version when set to null', () => {
    const agg = new MetricsAggregator();
    agg.setVersion('v1');
    agg.setVersion(null);
    expect(agg.getVersion()).toBe('');
  });

  it('tracks bucket count incrementally and resets on drain', () => {
    const agg = new MetricsAggregator();
    agg.record('flag-a', 'on', 'STATIC', '', 1_700_000_000);
    agg.record('flag-a', 'off', 'DEFAULT', '', 1_700_000_000);
    expect(agg.bucketCount()).toBe(2);

    agg.record('flag-a', 'on', 'STATIC', '', 1_700_000_000);
    expect(agg.bucketCount()).toBe(2);

    agg.drain();
    expect(agg.bucketCount()).toBe(0);
  });
});
