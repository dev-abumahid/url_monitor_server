export const QUEUE_NAMES = {
  MONITOR_TICK: 'monitor-tick',
  MONITOR_CHECK: 'monitor-check',
  MONITOR_CLEANUP: 'monitor-cleanup',
  NOTIFICATION_SEND: 'notification-send',
} as const;

export type TQueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
