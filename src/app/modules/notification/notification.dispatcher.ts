import type { Job } from 'pg-boss';
import { configs } from '../../configs/index.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { defineQueue } from '../../queues/define_queue.js';
import { QUEUE_NAMES } from '../../queues/queue_names.js';
import { safeSendError } from './notification.errors.js';
import { buildNotificationMessage } from './notification.message.js';
import { senders } from './senders/index.js';

/** Ids only: no secrets and no response bodies ever go into job payloads (stored in Postgres). */
export type TNotificationJob = { eventId: string; channelId: string };

type TJobWithRetries = Pick<Job, 'id'> & { retryCount?: number; retryLimit?: number };

const MAX_ATTEMPTS = 3;

const recordDelivery = async (
  job: TNotificationJob,
  outcome: { status: 'SENT'; sentAt: Date } | { status: 'FAILED'; error: string },
) => {
  const data =
    outcome.status === 'SENT'
      ? { status: outcome.status, sentAt: outcome.sentAt, error: null }
      : { status: outcome.status, error: outcome.error };

  await prisma.notificationDelivery.upsert({
    where: { eventId_channelId: { eventId: job.eventId, channelId: job.channelId } },
    create: { ...job, ...data, attempts: 1 },
    update: { ...data, attempts: { increment: 1 } },
  });
};

/**
 * Sends one event to one channel. Up to 3 attempts with backoff through the
 * queue; a permanent failure (wrong chat id, not configured) stops at once.
 * A delivery already marked SENT is never sent again.
 */
export const processNotificationJob = async (payload: TNotificationJob, job: TJobWithRetries) => {
  if (!configs.notifications.enabled) return;

  const delivered = await prisma.notificationDelivery.findUnique({
    where: { eventId_channelId: payload },
    select: { status: true },
  });
  if (delivered?.status === 'SENT') return;

  const [channel, event] = await Promise.all([
    prisma.notificationChannel.findUnique({ where: { id: payload.channelId } }),
    prisma.statusEvent.findUnique({
      where: { id: payload.eventId },
      include: {
        project: { select: { id: true, name: true, healthCheckUrl: true } },
        check: { select: { statusCode: true, errorMessage: true } },
      },
    }),
  ]);
  if (!channel || !event || !channel.isEnabled) return;

  let downtimeMs: number | null = null;
  if (event.transition === 'RECOVERED') {
    const wentDown = await prisma.statusEvent.findFirst({
      where: {
        projectId: event.projectId,
        transition: 'WENT_DOWN',
        occurredAt: { lt: event.occurredAt },
      },
      orderBy: { occurredAt: 'desc' },
      select: { occurredAt: true },
    });
    downtimeMs = wentDown ? event.occurredAt.getTime() - wentDown.occurredAt.getTime() : null;
  }

  const message = buildNotificationMessage({
    transition: event.transition,
    projectId: event.project.id,
    projectName: event.project.name,
    healthCheckUrl: event.project.healthCheckUrl,
    statusCode: event.check.statusCode,
    errorMessage: event.check.errorMessage,
    occurredAt: event.occurredAt,
    downtimeMs,
  });

  try {
    await senders[channel.type].send(channel.target, message);
    const sentAt = new Date();
    await recordDelivery(payload, { status: 'SENT', sentAt });
    await prisma.notificationChannel.update({
      where: { id: channel.id },
      data: { lastSentAt: sentAt, lastError: null },
    });
    logger.info(
      {
        eventId: event.id,
        channelId: channel.id,
        type: channel.type,
        transition: event.transition,
      },
      'Notification sent',
    );
  } catch (error) {
    const { message: reason, retryable } = safeSendError(error);
    const attempt = (job.retryCount ?? 0) + 1;
    const finalAttempt = !retryable || attempt >= Math.min(MAX_ATTEMPTS, (job.retryLimit ?? 2) + 1);

    await recordDelivery(payload, { status: 'FAILED', error: reason });
    logger.warn(
      { eventId: event.id, channelId: channel.id, type: channel.type, attempt, retryable, reason },
      'Notification failed',
    );

    if (finalAttempt) {
      await prisma.notificationChannel.update({
        where: { id: channel.id },
        data: { lastError: reason },
      });
      return;
    }
    // Retried by pg-boss with backoff. The original error is deliberately not
    // attached: pg-boss stores thrown errors in Postgres, and an unknown error
    // could carry a request URL with the bot token.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(reason);
  }
};

export const notificationQueue = defineQueue<TNotificationJob>({
  name: QUEUE_NAMES.NOTIFICATION_SEND,
  queueOptions: {
    policy: 'exclusive',
    retryLimit: MAX_ATTEMPTS - 1,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 60,
  },
  workOptions: { includeMetadata: true, pollingIntervalSeconds: 2 },
  handler: processNotificationJob,
});

/**
 * Called after the check transaction committed and created a state-change
 * event: one job per enabled channel of the owner that subscribes to it. The
 * singleton key (event + channel) keeps a job from being queued twice.
 * Failures here are logged and never affect the check itself.
 */
export const enqueueNotificationsForEvent = async (eventId: string): Promise<number> => {
  if (!configs.notifications.enabled) return 0;

  try {
    const event = await prisma.statusEvent.findUnique({
      where: { id: eventId },
      select: { transition: true, project: { select: { ownerId: true } } },
    });
    if (!event) return 0;

    const channels = await prisma.notificationChannel.findMany({
      where: { ownerId: event.project.ownerId, isEnabled: true, events: { has: event.transition } },
      select: { id: true },
    });

    const jobIds = await Promise.all(
      channels.map((channel) =>
        notificationQueue.send(
          { eventId, channelId: channel.id },
          { singletonKey: `${eventId}:${channel.id}` },
        ),
      ),
    );
    return jobIds.filter(Boolean).length;
  } catch (error) {
    logger.error({ eventId, err: error }, 'Could not enqueue notifications');
    return 0;
  }
};
