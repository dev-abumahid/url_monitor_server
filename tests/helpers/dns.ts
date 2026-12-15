import dns from 'node:dns';
import { vi } from 'vitest';

export type TDnsAnswer = Array<{ address: string; family: 4 | 6 }>;

/**
 * Replaces the resolver used by the SSRF check, so tests never touch the
 * network. Unknown host names fail like a real `ENOTFOUND`.
 */
export const mockDns = (answers: Record<string, TDnsAnswer | Error>) =>
  vi.spyOn(dns.promises, 'lookup').mockImplementation((async (hostname: string) => {
    const answer = answers[hostname];
    if (answer instanceof Error) throw answer;
    if (!answer) {
      throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' });
    }
    return answer;
  }) as unknown as typeof dns.promises.lookup);

export const PUBLIC_DNS: Record<string, TDnsAnswer> = {
  'techzaa.tech': [{ address: '93.184.216.34', family: 4 }],
  'api.techzaa.tech': [{ address: '93.184.216.35', family: 4 }],
  'new.techzaa.tech': [{ address: '93.184.216.36', family: 4 }],
};
