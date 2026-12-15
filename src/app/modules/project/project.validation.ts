import z from 'zod';
import { checkUrlSyntax, SSRF_REASON_MESSAGES } from '../../utils/ssrf.js';
import {
  ALLOWED_INTERVALS,
  BODY_RULE_MAX_LENGTH,
  HTTP_METHODS,
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  PROJECT_NAME_MAX,
  PROJECT_NAME_MIN,
  PROJECT_SORT_FIELDS,
  PROJECT_STATUSES,
  STATUS_CODE_MAX,
  STATUS_CODE_MIN,
  TIMEOUT_MS_MAX,
  TIMEOUT_MS_MIN,
  URL_MAX_LENGTH,
} from './project.constant.js';

const httpUrl = (label: string) =>
  z
    .string(`${label} is required`)
    .trim()
    .min(1, `${label} is required`)
    .max(URL_MAX_LENGTH, `${label} must be at most ${URL_MAX_LENGTH} characters`)
    .superRefine((value, ctx) => {
      const result = checkUrlSyntax(value);
      if (!result.allowed) {
        ctx.addIssue({ code: 'custom', message: SSRF_REASON_MESSAGES[result.reason] });
      }
    });

const projectFields = {
  name: z
    .string('Project name is required')
    .trim()
    .min(PROJECT_NAME_MIN, `Project name must be at least ${PROJECT_NAME_MIN} characters`)
    .max(PROJECT_NAME_MAX, `Project name must be at most ${PROJECT_NAME_MAX} characters`),
  liveUrl: httpUrl('Live URL'),
  healthCheckUrl: httpUrl('Health check URL'),
  method: z.enum(HTTP_METHODS, 'Method must be GET, HEAD or POST'),
  expectedStatusCode: z
    .number('Expected status code must be a number')
    .int('Expected status code must be a whole number')
    .min(
      STATUS_CODE_MIN,
      `Expected status code must be between ${STATUS_CODE_MIN} and ${STATUS_CODE_MAX}`,
    )
    .max(
      STATUS_CODE_MAX,
      `Expected status code must be between ${STATUS_CODE_MIN} and ${STATUS_CODE_MAX}`,
    ),
  intervalMinutes: z
    .number('Check interval must be a number')
    .refine((value) => (ALLOWED_INTERVALS as readonly number[]).includes(value), {
      error: `Check interval must be one of: ${ALLOWED_INTERVALS.join(', ')} minutes`,
    }),
  timeoutMs: z
    .number('Timeout must be a number')
    .int('Timeout must be a whole number of milliseconds')
    .min(TIMEOUT_MS_MIN, `Timeout must be between ${TIMEOUT_MS_MIN} and ${TIMEOUT_MS_MAX} ms`)
    .max(TIMEOUT_MS_MAX, `Timeout must be between ${TIMEOUT_MS_MIN} and ${TIMEOUT_MS_MAX} ms`),
  isActive: z.boolean('isActive must be true or false'),
  // Empty strings mean "no body check".
  expectedResponseField: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string('Expected response field must be text')
      .trim()
      .max(
        BODY_RULE_MAX_LENGTH,
        `Expected response field must be at most ${BODY_RULE_MAX_LENGTH} characters`,
      )
      .regex(
        /^[A-Za-z0-9_$-]+(\.[A-Za-z0-9_$-]+)*$/,
        'Use a dot path such as status or checks.database',
      )
      .nullable(),
  ),
  expectedResponseValue: z.preprocess(
    (value) => (value === '' ? null : value),
    z
      .string('Expected response value must be text')
      .max(
        BODY_RULE_MAX_LENGTH,
        `Expected response value must be at most ${BODY_RULE_MAX_LENGTH} characters`,
      )
      .nullable(),
  ),
};

/** Body validation needs both a field and a value, or neither. */
export const bodyRuleIssue = (
  field: string | null | undefined,
  value: string | null | undefined,
): { path: 'expectedResponseField' | 'expectedResponseValue'; message: string } | null => {
  const hasField = field !== null && field !== undefined;
  const hasValue = value !== null && value !== undefined;
  if (hasField === hasValue) return null;
  return hasField
    ? { path: 'expectedResponseValue', message: 'Set the expected value too, or clear both fields' }
    : { path: 'expectedResponseField', message: 'Set the field too, or clear both fields' };
};

const create_project_fields = z.strictObject({
  name: projectFields.name,
  liveUrl: projectFields.liveUrl,
  healthCheckUrl: projectFields.healthCheckUrl,
  method: projectFields.method.optional(),
  expectedStatusCode: projectFields.expectedStatusCode.optional(),
  intervalMinutes: projectFields.intervalMinutes.optional(),
  timeoutMs: projectFields.timeoutMs.optional(),
  isActive: projectFields.isActive.optional(),
  monitorLiveUrl: z.boolean('monitorLiveUrl must be true or false').optional(),
  expectedResponseField: projectFields.expectedResponseField.optional(),
  expectedResponseValue: projectFields.expectedResponseValue.optional(),
});

const create_project = create_project_fields.superRefine((body, ctx) => {
  const issue = bodyRuleIssue(body.expectedResponseField, body.expectedResponseValue);
  if (issue) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
});

// Both-or-neither for updates is checked against the stored values in the service.
const update_project = create_project_fields
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    error: 'Provide at least one field to update',
  });

const booleanString = z
  .enum(['true', 'false'], 'isActive must be "true" or "false"')
  .transform((value) => value === 'true');

const list_projects_query = z.strictObject({
  q: z.string().trim().max(URL_MAX_LENGTH).optional(),
  status: z.enum(PROJECT_STATUSES, 'Status must be UP, DOWN, UNKNOWN or DEGRADED').optional(),
  isActive: booleanString.optional(),
  sortBy: z.enum(PROJECT_SORT_FIELDS).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(LIST_LIMIT_MAX, `Limit must be at most ${LIST_LIMIT_MAX}`)
    .default(LIST_LIMIT_DEFAULT),
});

const project_id_params = z.object({
  id: z.uuid('Project id must be a valid UUID'),
});

const isoDate = (label: string) =>
  z.iso
    .datetime({ offset: true, error: `${label} must be an ISO 8601 date-time` })
    .transform((value) => new Date(value));

const list_checks_query = z
  .strictObject({
    page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1, 'Limit must be at least 1')
      .max(LIST_LIMIT_MAX, `Limit must be at most ${LIST_LIMIT_MAX}`)
      .default(LIST_LIMIT_DEFAULT),
    status: z.enum(['UP', 'DOWN'], 'Status must be UP or DOWN').optional(),
    target: z.enum(['HEALTH', 'LIVE'], 'target must be HEALTH or LIVE').default('HEALTH'),
    from: isoDate('from').optional(),
    to: isoDate('to').optional(),
  })
  .refine((query) => !query.from || !query.to || query.from < query.to, {
    error: '"from" must be before "to"',
    path: ['from'],
  });

const uptime_query = z.strictObject({
  range: z.enum(['24h', '7d', '30d'], 'range must be 24h, 7d or 30d'),
});

const response_times_query = z.strictObject({
  range: z.enum(['24h', '7d'], 'range must be 24h or 7d').default('24h'),
  bucket: z.enum(['none', 'hour'], 'bucket must be none or hour').default('none'),
});

export type TUptimeQuery = z.infer<typeof uptime_query>;
export type TResponseTimesQuery = z.infer<typeof response_times_query>;
export type TListChecksQuery = z.infer<typeof list_checks_query>;
export type TCreateProjectInput = z.infer<typeof create_project>;
export type TUpdateProjectInput = z.infer<typeof update_project>;
export type TListProjectsQuery = z.infer<typeof list_projects_query>;

export const project_validation = {
  create_project,
  update_project,
  list_projects_query,
  project_id_params,
  list_checks_query,
  uptime_query,
  response_times_query,
};
