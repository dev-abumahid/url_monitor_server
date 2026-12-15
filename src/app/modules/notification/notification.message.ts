import type { StatusTransition } from '@prisma/client';
import { configs } from '../../configs/index.js';

export type TNotificationEventInfo = {
  transition: StatusTransition | 'TEST';
  projectId: string;
  projectName: string;
  healthCheckUrl: string;
  statusCode: number | null;
  errorMessage: string | null;
  occurredAt: Date;
  /** Recoveries: how long the project was DOWN. */
  downtimeMs?: number | null;
};

export type TNotificationMessage = {
  title: string;
  /** Plain-text lines, in display order. */
  lines: Array<{ label: string; value: string }>;
  link: string | null;
  info: TNotificationEventInfo;
};

const MAX_ERROR_LENGTH = 200;

export const formatDuration = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days && `${days} d`, hours && `${hours} h`, rest && `${rest} min`]
    .filter(Boolean)
    .join(' ');
};

const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const projectLink = (projectId: string) =>
  `${configs.jwt.front_end_url.replace(/\/+$/, '')}/projects/${encodeURIComponent(projectId)}`;

/** Every notification text is built here, for all channels. */
export const buildNotificationMessage = (info: TNotificationEventInfo): TNotificationMessage => {
  const time = `${info.occurredAt.toISOString().replace('T', ' ').slice(0, 19)} UTC`;

  if (info.transition === 'TEST') {
    return {
      title: '🔔 Test notification from URL Monitor',
      lines: [
        { label: 'Message', value: 'This is a test notification from URL Monitor.' },
        { label: 'Time', value: time },
      ],
      link: null,
      info,
    };
  }

  const down = info.transition === 'WENT_DOWN';
  const lines: TNotificationMessage['lines'] = [
    { label: 'Project', value: info.projectName },
    { label: 'Health check URL', value: info.healthCheckUrl },
    { label: 'Status', value: down ? 'DOWN' : 'UP' },
  ];
  if (info.statusCode !== null)
    lines.push({ label: 'HTTP status', value: String(info.statusCode) });
  if (down && info.errorMessage) {
    lines.push({ label: 'Error', value: truncate(info.errorMessage, MAX_ERROR_LENGTH) });
  }
  if (!down && info.downtimeMs)
    lines.push({ label: 'Downtime', value: formatDuration(info.downtimeMs) });
  lines.push({ label: 'Time', value: time });

  return {
    title: down ? `🔴 ${info.projectName} is DOWN` : `🟢 ${info.projectName} recovered`,
    lines,
    link: projectLink(info.projectId),
    info,
  };
};

/** Plain-text rendering shared by Telegram and the email text part. */
export const renderPlainText = (message: TNotificationMessage): string =>
  [
    message.title,
    '',
    ...message.lines.map((line) => `${line.label}: ${line.value}`),
    ...(message.link ? ['', `Details: ${message.link}`] : []),
  ].join('\n');
