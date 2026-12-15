import { configs } from '../../../configs/index.js';
import { statusChangeEmailTemplate } from '../../../templates/statusChangeEmailTemplate.js';
import sendMail from '../../../utils/mail_sender.js';
import { NotificationSendError } from '../notification.errors.js';
import { renderPlainText } from '../notification.message.js';
import type { TChannelSender } from './sender.types.js';

const subjectFor = (title: string) => `[URL Monitor] ${title.replace(/^\S+\s/, '')}`;

/** Email through the existing SMTP settings (APP_USER_EMAIL, SMTP_HOST, ...). */
export const emailSender: TChannelSender = {
  unavailableReason: () =>
    configs.email.from && configs.email.app_email
      ? null
      : 'Email is not configured on the server (SMTP settings are missing)',

  send: async (target, message) => {
    const reason = emailSender.unavailableReason();
    if (reason) throw new NotificationSendError(reason, { retryable: false });

    try {
      await sendMail({
        to: target,
        subject: subjectFor(message.title),
        textBody: renderPlainText(message),
        htmlBody: statusChangeEmailTemplate(message),
      });
    } catch (error) {
      // SMTP answers are kept to their code; credentials never reach the message.
      const code =
        error && typeof error === 'object' && 'responseCode' in error
          ? ` (SMTP ${String((error as { responseCode: unknown }).responseCode)})`
          : '';
      const permanent =
        typeof (error as { responseCode?: unknown })?.responseCode === 'number' &&
        ((error as { responseCode: number }).responseCode === 550 ||
          (error as { responseCode: number }).responseCode === 553);
      throw new NotificationSendError(`Email: sending failed${code}`, { retryable: !permanent });
    }
  },
};
