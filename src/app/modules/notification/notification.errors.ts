/**
 * A failed send. `retryable: false` for answers that will not change on retry
 * (wrong chat id, bot blocked, not configured). The message is safe to store
 * and show: it never contains a token, credentials or a full request URL.
 */
export class NotificationSendError extends Error {
  readonly retryable: boolean;

  constructor(message: string, { retryable }: { retryable: boolean }) {
    super(message);
    this.name = 'NotificationSendError';
    this.retryable = retryable;
  }
}

export const safeSendError = (error: unknown): { message: string; retryable: boolean } => {
  if (error instanceof NotificationSendError) {
    return { message: error.message.slice(0, 500), retryable: error.retryable };
  }
  // Unknown errors may carry internals (URLs, hosts); only their type is kept.
  return {
    message: `Sending failed (${error instanceof Error ? error.name : 'unknown error'})`,
    retryable: true,
  };
};
