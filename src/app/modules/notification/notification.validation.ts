import z from 'zod';

const TRANSITIONS = ['WENT_DOWN', 'RECOVERED'] as const;

const name = z
  .string('Name is required')
  .trim()
  .min(1, 'Name is required')
  .max(100, 'Name must be at most 100 characters');

const events = z
  .array(z.enum(TRANSITIONS, 'Events must be WENT_DOWN and/or RECOVERED'))
  .min(1, 'Choose at least one event')
  .transform((list) => [...new Set(list)]);

const emailTarget = z
  .string('Email address is required')
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address'));

// Numeric chat id; group chats start with "-".
const telegramTarget = z
  .string('Chat id is required')
  .trim()
  .regex(/^-?\d{1,20}$/, 'Enter a numeric Telegram chat id (groups start with -)');

const create_channel = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('EMAIL'),
    name,
    target: emailTarget,
    isEnabled: z.boolean().optional(),
    events: events.optional(),
  }),
  z.strictObject({
    type: z.literal('TELEGRAM'),
    name,
    target: telegramTarget,
    isEnabled: z.boolean().optional(),
    events: events.optional(),
  }),
]);

// The type cannot change; `target` is validated against the stored type in the service.
const update_channel = z
  .strictObject({
    name: name.optional(),
    target: z.string('Target must be text').trim().min(1, 'Target is required').optional(),
    isEnabled: z.boolean().optional(),
    events: events.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    error: 'Provide at least one field to update',
  });

const channel_id_params = z.object({ id: z.uuid('Channel id must be a valid UUID') });

export type TCreateChannelInput = z.infer<typeof create_channel>;
export type TUpdateChannelInput = z.infer<typeof update_channel>;

export const notification_validation = {
  create_channel,
  update_channel,
  channel_id_params,
  emailTarget,
  telegramTarget,
};
