import type { NotificationChannelType } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../utils/app_error.js';
import type { JwtPayloadType } from '../../utils/JWT.js';
import { safeSendError } from './notification.errors.js';
import { buildNotificationMessage } from './notification.message.js';
import {
  notification_validation,
  type TCreateChannelInput,
  type TUpdateChannelInput,
} from './notification.validation.js';
import { senders } from './senders/index.js';

const TEST_COOLDOWN_MS = 30_000;

/** Everything the API returns about a channel. No secrets exist to leak. */
const CHANNEL_PUBLIC_SELECT = {
  id: true,
  type: true,
  name: true,
  target: true,
  isEnabled: true,
  events: true,
  lastSentAt: true,
  lastError: true,
  createdAt: true,
  updatedAt: true,
} as const;

const ownerOf = (req: Request): string => (req.user as JwtPayloadType).accountId;

const findOwnedOrThrow = async (ownerId: string, id: string) => {
  const channel = await prisma.notificationChannel.findFirst({ where: { id, ownerId } });
  if (!channel) throw new AppError('Notification channel not found', 404);
  return channel;
};

const assertTypeAvailable = (type: NotificationChannelType) => {
  const reason = senders[type].unavailableReason();
  if (reason) throw new AppError(reason, 422, [{ path: 'type', message: reason }]);
};

const list_channels_from_db = async (req: Request) =>
  prisma.notificationChannel.findMany({
    where: { ownerId: ownerOf(req) },
    orderBy: { createdAt: 'asc' },
    select: CHANNEL_PUBLIC_SELECT,
  });

const create_channel_into_db = async (req: Request) => {
  const payload = req.body as TCreateChannelInput;
  assertTypeAvailable(payload.type);

  return prisma.notificationChannel.create({
    data: { ...payload, ownerId: ownerOf(req) },
    select: CHANNEL_PUBLIC_SELECT,
  });
};

const update_channel_into_db = async (req: Request) => {
  const id = req.params.id as string;
  const current = await findOwnedOrThrow(ownerOf(req), id);
  const payload = req.body as TUpdateChannelInput;

  let target = payload.target;
  if (target !== undefined) {
    const schema =
      current.type === 'EMAIL'
        ? notification_validation.emailTarget
        : notification_validation.telegramTarget;
    const parsed = schema.safeParse(target);
    if (!parsed.success) {
      throw new AppError('Validation Error', 400, [
        { path: 'target', message: parsed.error.issues[0]?.message ?? 'Invalid target' },
      ]);
    }
    target = parsed.data;
  }

  return prisma.notificationChannel.update({
    where: { id },
    data: { ...payload, ...(target !== undefined && { target }) },
    select: CHANNEL_PUBLIC_SELECT,
  });
};

const delete_channel_from_db = async (req: Request) => {
  const id = req.params.id as string;
  await findOwnedOrThrow(ownerOf(req), id);
  await prisma.notificationChannel.delete({ where: { id } });
  return null;
};

/**
 * Sends a fixed test message right away through the real sender (not the
 * queue). Works for disabled channels too, so a channel can be tried first.
 * Limited to one test per channel every 30 s; the time is kept in the database.
 */
const send_test_notification = async (req: Request) => {
  const id = req.params.id as string;
  const channel = await findOwnedOrThrow(ownerOf(req), id);

  if (channel.lastTestAt) {
    const remaining = channel.lastTestAt.getTime() + TEST_COOLDOWN_MS - Date.now();
    if (remaining > 0) {
      const seconds = Math.ceil(remaining / 1000);
      throw new AppError(
        `A test was sent a moment ago. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`,
        429,
      );
    }
  }

  const now = new Date();
  await prisma.notificationChannel.update({ where: { id }, data: { lastTestAt: now } });

  const message = buildNotificationMessage({
    transition: 'TEST',
    projectId: '',
    projectName: 'URL Monitor',
    healthCheckUrl: '',
    statusCode: null,
    errorMessage: null,
    occurredAt: now,
  });

  try {
    await senders[channel.type].send(channel.target, message);
  } catch (error) {
    const { message: reason } = safeSendError(error);
    await prisma.notificationChannel.update({ where: { id }, data: { lastError: reason } });
    // 502: the provider refused; the message is safe (no tokens or credentials).
    throw new AppError(reason, 502);
  }

  await prisma.notificationChannel.update({
    where: { id },
    data: { lastSentAt: new Date(), lastError: null },
  });
  return { sent: true };
};

export const notification_services = {
  list_channels_from_db,
  create_channel_into_db,
  update_channel_into_db,
  delete_channel_from_db,
  send_test_notification,
};
