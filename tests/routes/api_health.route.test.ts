import { describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';
import { prismaMock } from '../mocks/prisma.mock.js';

const url = '/api/health';
const MINUTE = 60_000;

describe(`GET ${url}`, () => {
  it('reports a healthy API, database and scheduler without authentication', async () => {
    const lastTick = new Date(Date.now() - 5 * MINUTE);
    prismaMock.systemState.findUnique.mockResolvedValue({ value: lastTick });

    const res = await api().get(url);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'Service is healthy',
      data: {
        status: 'ok',
        database: 'connected',
        schedulerLastTickAt: lastTick.toISOString(),
        timestamp: expect.any(String),
      },
      meta: null,
    });
    expect(new Date(res.body.data.timestamp).toISOString()).toBe(res.body.data.timestamp);
    expect(prismaMock.systemState.findUnique).toHaveBeenCalledTimes(1);
    expect(prismaMock.systemState.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'schedulerLastTickAt' } }),
    );
  });

  it('is degraded but still 200 when the last tick is older than two intervals (40 min)', async () => {
    const lastTick = new Date(Date.now() - 45 * MINUTE);
    prismaMock.systemState.findUnique.mockResolvedValue({ value: lastTick });

    const res = await api().get(url);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      message: 'Scheduler has not run recently',
      data: {
        status: 'degraded',
        database: 'connected',
        schedulerLastTickAt: lastTick.toISOString(),
      },
    });
  });

  it('stays ok for a tick 35 minutes ago', async () => {
    prismaMock.systemState.findUnique.mockResolvedValue({
      value: new Date(Date.now() - 35 * MINUTE),
    });

    const res = await api().get(url);

    expect(res.body.data.status).toBe('ok');
  });

  it('stays ok when the scheduler never ticked but the app just started', async () => {
    prismaMock.systemState.findUnique.mockResolvedValue(null);

    const res = await api().get(url);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', schedulerLastTickAt: null });
  });

  it('answers 503 when the database query fails, without error details', async () => {
    prismaMock.systemState.findUnique.mockRejectedValue(
      new Error('connect ECONNREFUSED 10.0.0.5:5432'),
    );

    const res = await api().get(url);

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      success: false,
      message: 'Service is degraded',
      data: { status: 'degraded', database: 'disconnected', schedulerLastTickAt: null },
    });
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
  });
});
