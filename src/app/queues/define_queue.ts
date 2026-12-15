import type { Job, Queue, SendOptions, WorkOptions } from 'pg-boss';
import type { TQueueName } from './queue_names.js';
import { logger } from '../lib/logger.js';
import { loggableError } from '../utils/error_summary.js';
import { getBoss } from './pg_boss.js';

type TQueueDefinition<TPayload extends object> = {
  name: TQueueName;
  /** Queue level defaults (retries, retention, ...) applied when the queue is created. */
  queueOptions?: Omit<Queue, 'name'>;
  /** Per job defaults, can be overridden on every `send()`. */
  sendOptions?: SendOptions;
  workOptions?: WorkOptions & { localConcurrency?: number };
  handler: (payload: TPayload, job: Job<TPayload>) => Promise<void>;
};

export type TQueue<TPayload extends object> = {
  name: TQueueName;
  send: (payload: TPayload, options?: SendOptions) => Promise<string | null>;
  ensure: () => Promise<void>;
  registerWorker: () => Promise<void>;
};

/**
 * Wraps a pg-boss queue so producers only deal with a typed `send()` and the
 * worker registration lives next to the payload type.
 */
export const defineQueue = <TPayload extends object>(
  definition: TQueueDefinition<TPayload>,
): TQueue<TPayload> => {
  const { name, queueOptions, sendOptions, workOptions, handler } = definition;
  let ensured: Promise<void> | null = null;

  // pg-boss requires the queue row to exist before a job can be inserted.
  // `create_queue` is an upsert, so this is safe to call from every process.
  const ensure = async (): Promise<void> => {
    if (!ensured) {
      ensured = (async () => {
        const boss = await getBoss();
        await boss.createQueue(name, queueOptions);
      })().catch((error) => {
        ensured = null;
        throw error;
      });
    }
    return ensured;
  };

  const send = async (payload: TPayload, options?: SendOptions) => {
    await ensure();
    const boss = await getBoss();
    return boss.send(name, payload, { ...sendOptions, ...options });
  };

  const registerWorker = async (): Promise<void> => {
    await ensure();
    const boss = await getBoss();

    await boss.work<TPayload>(name, { batchSize: 1, ...workOptions }, async (jobs) => {
      for (const job of jobs) {
        try {
          await handler(job.data, job);
        } catch (error) {
          // Re-throwing lets pg-boss retry the job according to the queue policy.
          logger.error({ err: loggableError(error), queue: name, jobId: job.id }, 'Job failed');
          throw error;
        }
      }
    });

    logger.info(`Worker registered for queue: ${name}`);
  };

  return { name, send, ensure, registerWorker };
};
