import { describe, expect, it } from 'vitest';
import { parseDurationMs } from '../../src/app/utils/duration.js';

describe('parseDurationMs', () => {
  it.each([
    ['3600', 3_600_000],
    ['30s', 30_000],
    ['15m', 900_000],
    ['12h', 43_200_000],
    ['7d', 604_800_000],
    ['2w', 1_209_600_000],
    [' 7d ', 604_800_000],
  ])('parses %j', (input, expected) => {
    expect(parseDurationMs(input)).toBe(expected);
  });

  it.each(['', '0', '0d', '7 days', '-1h', '1.5h', 'abc', '10y'])('rejects %j', (input) => {
    expect(parseDurationMs(input)).toBeNull();
  });
});
