import { describe, expect, it } from 'vitest';
import { isSchedulerStale } from '../../src/app/modules/health/health.service.js';

const MINUTE = 60_000;

describe('isSchedulerStale (default cron: every 20 minutes)', () => {
  const now = Date.now();

  it.each([
    [0, false],
    [39, false],
    [41, true],
    [120, true],
  ])('a tick %i minutes ago is stale: %s', (minutesAgo, stale) => {
    expect(isSchedulerStale(new Date(now - minutesAgo * MINUTE), now)).toBe(stale);
  });

  it('is stale when it never ticked and the app has been up longer than one interval', () => {
    expect(isSchedulerStale(null, now + 21 * MINUTE)).toBe(true);
  });

  it('is not stale when it never ticked and the app just started', () => {
    expect(isSchedulerStale(null, now)).toBe(false);
  });
});
