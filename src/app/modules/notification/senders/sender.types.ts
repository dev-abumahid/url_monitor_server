import type { NotificationChannelType } from '@prisma/client';
import type { TNotificationMessage } from '../notification.message.js';

/** One implementation per channel type. Throws NotificationSendError on failure. */
export type TChannelSender = {
  send: (target: string, message: TNotificationMessage) => Promise<void>;
  /** A reason sending is impossible on this server (not configured), or null. */
  unavailableReason: () => string | null;
};

export type TSenderRegistry = Record<NotificationChannelType, TChannelSender>;
