import { configs } from '../../../configs/index.js';
import { NotificationSendError } from '../notification.errors.js';
import { renderPlainText } from '../notification.message.js';
import type { TChannelSender } from './sender.types.js';

// Fixed, trusted host. Never configurable by users, so it bypasses the SSRF guard.
const TELEGRAM_API = 'https://api.telegram.org';
const TIMEOUT_MS = 10_000;
const MAX_INLINE_RETRY_AFTER_S = 10;

type TTelegramResponse = {
  ok: boolean;
  description?: string;
  parameters?: { retry_after?: number };
};

const post = (token: string, body: object) =>
  fetch(`${TELEGRAM_API}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

/**
 * Telegram Bot API `sendMessage`, plain text (no parse mode, so nothing needs
 * escaping). The token is part of the URL: errors are rebuilt from the status
 * and Telegram's description only, never from the request or its URL.
 */
export const telegramSender: TChannelSender = {
  unavailableReason: () =>
    configs.notifications.telegram_bot_token
      ? null
      : 'Telegram is not configured on the server (TELEGRAM_BOT_TOKEN is not set)',

  send: async (target, message) => {
    const token = configs.notifications.telegram_bot_token;
    if (!token) {
      throw new NotificationSendError(telegramSender.unavailableReason() as string, {
        retryable: false,
      });
    }

    const body = {
      chat_id: target,
      text: renderPlainText(message),
      disable_web_page_preview: true,
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let response: Response;
      try {
        response = await post(token, body);
      } catch (error) {
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        throw new NotificationSendError(
          timedOut ? 'Telegram: no response within 10 s' : 'Telegram: network error',
          { retryable: true },
        );
      }

      if (response.ok) return;

      const data = (await response.json().catch(() => ({}))) as TTelegramResponse;
      const description = (data.description ?? `HTTP ${response.status}`).slice(0, 200);

      if (response.status === 400 || response.status === 403 || response.status === 401) {
        // Wrong chat id, bot blocked or removed, bad token: retrying will not help.
        throw new NotificationSendError(`Telegram: ${description}`, { retryable: false });
      }

      const retryAfter = data.parameters?.retry_after;
      if (
        response.status === 429 &&
        attempt === 0 &&
        retryAfter !== undefined &&
        retryAfter <= MAX_INLINE_RETRY_AFTER_S
      ) {
        // Honor Telegram's short back-off once before handing over to the queue retries.
        await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
        continue;
      }

      throw new NotificationSendError(`Telegram: ${description}`, { retryable: true });
    }
  },
};
