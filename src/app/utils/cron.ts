import { CronExpressionParser } from 'cron-parser';

/** Throws when the expression is not a valid 5-field cron expression. */
export const assertCron = (expression: string): void => {
  if (expression.trim().split(/\s+/).length !== 5) {
    throw new Error('must be a cron expression with 5 fields');
  }
  CronExpressionParser.parse(expression, { tz: 'UTC' });
};

/**
 * The longest gap between the next few occurrences, in milliseconds. Used to
 * decide when a scheduler that has not ticked should count as stuck.
 */
export const cronIntervalMs = (expression: string, from = new Date()): number => {
  const parsed = CronExpressionParser.parse(expression, { tz: 'UTC', currentDate: from });
  const times = Array.from({ length: 4 }, () => parsed.next().getTime());
  return Math.max(...times.slice(1).map((time, index) => time - times[index]));
};
