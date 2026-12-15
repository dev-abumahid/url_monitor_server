import type { TNotificationMessage } from '../modules/notification/notification.message.js';

/** Every dynamic value goes through this: project names and errors are untrusted text. */
export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const statusChangeEmailTemplate = (message: TNotificationMessage): string => {
  const transition = message.info.transition;
  const accent =
    transition === 'WENT_DOWN' ? '#b42318' : transition === 'RECOVERED' ? '#067647' : '#344054';

  const rows = message.lines
    .map(
      (line) => `
          <tr>
            <td style="padding:6px 12px 6px 0;color:#667085;white-space:nowrap;vertical-align:top;">${escapeHtml(line.label)}</td>
            <td style="padding:6px 0;color:#101828;word-break:break-word;">${escapeHtml(line.value)}</td>
          </tr>`,
    )
    .join('');

  const button = message.link
    ? `<p style="margin:24px 0 0;">
          <a href="${escapeHtml(message.link)}" style="display:inline-block;background:#101828;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600;">Open project</a>
        </p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(message.title)}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f5f5f4;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border-top:4px solid ${accent};">
      <tr>
        <td style="padding:24px;">
          <h1 style="margin:0 0 16px;font-size:20px;color:#101828;">${escapeHtml(message.title)}</h1>
          <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;">${rows}
          </table>
          ${button}
          <p style="margin:24px 0 0;font-size:12px;color:#98a2b3;">Sent by URL Monitor.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};
