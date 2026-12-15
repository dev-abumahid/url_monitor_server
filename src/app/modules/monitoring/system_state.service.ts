import { prisma } from '../../lib/prisma.js';

export const SYSTEM_STATE_KEYS = {
  SCHEDULER_LAST_TICK_AT: 'schedulerLastTickAt',
} as const;

export type TSystemStateKey = (typeof SYSTEM_STATE_KEYS)[keyof typeof SYSTEM_STATE_KEYS];

/** Stored in Postgres, so every replica reads the same value. `null` when never written. */
export const getSystemState = async (key: TSystemStateKey): Promise<Date | null> => {
  const row = await prisma.systemState.findUnique({ where: { key }, select: { value: true } });
  return row?.value ?? null;
};

export const setSystemState = async (key: TSystemStateKey, value: Date): Promise<void> => {
  await prisma.systemState.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
};
