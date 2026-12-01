import { describe, it, expect } from 'vitest';
import type { EvaluationDetails, FlagValue } from '@openfeature/core';
import { normalizeEvaluation } from './normalize';

describe('normalizeEvaluation', () => {
  it.each([
    ['a string version', { version: '1741780800' }, '1741780800'],
    ['a numeric version', { version: 1741780800 }, null],
    ['an empty version', { version: '' }, null],
    ['a whitespace version', { version: '  ' }, null],
    ['no version', {}, null],
  ])('reads evaluationVersion from %s', (_, flagMetadata, expected) => {
    const details = { flagKey: 'f', value: true, flagMetadata } as EvaluationDetails<FlagValue>;
    expect(normalizeEvaluation(details).evaluationVersion).toBe(expected);
  });
});
