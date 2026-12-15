import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../helpers/app.js';
import { mockDns, PUBLIC_DNS } from '../helpers/dns.js';
import { bearer, signAccessToken } from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

/** AC-04: private and local targets are refused before anything is stored. */
const blockedTargets = [
  'http://localhost:3000',
  'http://127.0.0.1',
  'http://10.0.0.5',
  'http://169.254.169.254',
  'https://intranet.example.com/health',
];

beforeEach(() => {
  mockDns({ ...PUBLIC_DNS, 'intranet.example.com': [{ address: '192.168.1.20', family: 4 }] });
});

describe('POST /api/projects with a private or local target (AC-04)', () => {
  it.each(blockedTargets)('refuses %s with 422 and creates nothing', async (target) => {
    const res = await api()
      .post('/api/projects')
      .set(...bearer(signAccessToken()))
      .send({ name: 'Internal', liveUrl: 'https://techzaa.tech', healthCheckUrl: target });

    expect(res.status).toBe(422);
    expect(res.body.errorSources).toEqual([
      {
        path: 'healthCheckUrl',
        message: 'This URL points to a private or reserved network address',
      },
    ]);
    expect(prismaMock.project.create).not.toHaveBeenCalled();
  });
});
