import { emailSender } from './email.sender.js';
import type { TSenderRegistry } from './sender.types.js';
import { telegramSender } from './telegram.sender.js';

export const senders: TSenderRegistry = {
  EMAIL: emailSender,
  TELEGRAM: telegramSender,
};
