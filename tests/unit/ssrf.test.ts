import dns from 'node:dns';
import { describe, expect, it, vi } from 'vitest';
import { checkUrl, checkUrlSyntax, isBlockedAddress } from '../../src/app/utils/ssrf.js';

type TLookupResult = Array<{ address: string; family: number }>;

const mockDns = (answers: Record<string, TLookupResult | Error>) =>
  vi.spyOn(dns.promises, 'lookup').mockImplementation((async (hostname: string) => {
    const answer = answers[hostname];
    if (!answer)
      throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' });
    if (answer instanceof Error) throw answer;
    return answer;
  }) as unknown as typeof dns.promises.lookup);

const v4 = (address: string) => ({ address, family: 4 });
const v6 = (address: string) => ({ address, family: 6 });

describe('isBlockedAddress', () => {
  it.each([
    ['0.0.0.0/8', '0.1.2.3'],
    ['10.0.0.0/8', '10.20.30.40'],
    ['100.64.0.0/10', '100.100.1.1'],
    ['127.0.0.0/8', '127.0.0.1'],
    ['127.0.0.0/8 (upper end)', '127.255.255.254'],
    ['169.254.0.0/16 (cloud metadata)', '169.254.169.254'],
    ['172.16.0.0/12 (lower end)', '172.16.0.1'],
    ['172.16.0.0/12 (upper end)', '172.31.255.255'],
    ['192.168.0.0/16', '192.168.1.1'],
    ['224.0.0.0/4 (multicast)', '239.255.255.250'],
    ['255.255.255.255 (broadcast)', '255.255.255.255'],
    [':: (unspecified)', '::'],
    ['::1 (loopback)', '::1'],
    ['fc00::/7 (unique local)', 'fd12:3456:789a::1'],
    ['fe80::/10 (link local)', 'fe80::1'],
    ['ff00::/8 (multicast)', 'ff02::1'],
    ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4-mapped private (hex form)', '::ffff:a00:1'],
    ['IPv4-mapped metadata', '::ffff:169.254.169.254'],
  ])('blocks %s', (_label, address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    ['public IPv4', '93.184.216.34'],
    ['just below 172.16.0.0/12', '172.15.255.255'],
    ['just above 172.16.0.0/12', '172.32.0.0'],
    ['just above 100.64.0.0/10', '100.128.0.0'],
    ['public IPv6', '2606:2800:220:1:248:1893:25c8:1946'],
    ['IPv4-mapped public', '::ffff:93.184.216.34'],
  ])('allows %s', (_label, address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });

  it('treats anything that is not an IP address as blocked', () => {
    expect(isBlockedAddress('example.com')).toBe(true);
  });
});

describe('checkUrlSyntax', () => {
  it.each([
    'file:///etc/passwd',
    'ftp://example.com/',
    'gopher://example.com/',
    'data:text/plain,hi',
    'javascript:alert(1)',
  ])('rejects the scheme of %s', (url) => {
    expect(checkUrlSyntax(url)).toEqual({ allowed: false, reason: 'INVALID_SCHEME' });
  });

  it.each([
    'http://user:pass@example.com/',
    'https://user@example.com/',
    'http://:secret@example.com/',
  ])('rejects credentials in %s', (url) => {
    expect(checkUrlSyntax(url)).toEqual({ allowed: false, reason: 'CREDENTIALS_NOT_ALLOWED' });
  });

  it('rejects URLs longer than 2048 characters', () => {
    const url = `https://example.com/${'a'.repeat(2048)}`;

    expect(checkUrlSyntax(url)).toEqual({ allowed: false, reason: 'URL_TOO_LONG' });
  });

  it('rejects something that is not a URL', () => {
    expect(checkUrlSyntax('not a url')).toEqual({ allowed: false, reason: 'INVALID_URL' });
  });

  it('normalizes the host name', () => {
    const result = checkUrlSyntax('https://API.Example.com./health');

    expect(result).toMatchObject({ allowed: true, hostname: 'api.example.com' });
  });
});

describe('checkUrl', () => {
  it('allows a public URL and returns every resolved address', async () => {
    mockDns({ 'api.example.com': [v4('93.184.216.34'), v6('2606:2800:220:1::1')] });

    const result = await checkUrl('https://api.example.com/health');

    expect(result).toMatchObject({
      allowed: true,
      hostname: 'api.example.com',
      addresses: [
        { address: '93.184.216.34', family: 4 },
        { address: '2606:2800:220:1::1', family: 6 },
      ],
    });
  });

  it.each([
    'http://localhost:3000',
    'http://LOCALHOST/',
    'http://localhost./',
    'http://app.localhost/',
    'http://127.0.0.1/',
    'http://10.0.0.5/',
    'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fe80::1]/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://0x7f.1/',
    'http://017700000001/',
  ])('blocks %s without any DNS lookup', async (url) => {
    const lookup = mockDns({});

    expect(await checkUrl(url)).toEqual({ allowed: false, reason: 'BLOCKED_ADDRESS' });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('blocks a host name that resolves to a private address', async () => {
    mockDns({ 'internal.example.com': [v4('10.1.2.3')] });

    expect(await checkUrl('https://internal.example.com/')).toEqual({
      allowed: false,
      reason: 'BLOCKED_ADDRESS',
    });
  });

  it('blocks a host name when any one of its addresses is private', async () => {
    mockDns({ 'mixed.example.com': [v4('93.184.216.34'), v4('192.168.0.10')] });

    expect(await checkUrl('https://mixed.example.com/')).toEqual({
      allowed: false,
      reason: 'BLOCKED_ADDRESS',
    });
  });

  it('blocks a host name that resolves to an IPv6 loopback', async () => {
    mockDns({ 'six.example.com': [v6('::1')] });

    expect(await checkUrl('https://six.example.com/')).toEqual({
      allowed: false,
      reason: 'BLOCKED_ADDRESS',
    });
  });

  it('reports a host name that does not resolve', async () => {
    mockDns({});

    expect(await checkUrl('https://nope.example.com/')).toEqual({
      allowed: false,
      reason: 'DNS_FAILED',
    });
  });

  it('checks the scheme before resolving anything', async () => {
    const lookup = mockDns({});

    expect(await checkUrl('ftp://example.com/')).toEqual({
      allowed: false,
      reason: 'INVALID_SCHEME',
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  describe('with allowPrivate (development only)', () => {
    it('allows private addresses', async () => {
      mockDns({ 'internal.example.com': [v4('10.1.2.3')], localhost: [v4('127.0.0.1')] });

      expect(await checkUrl('http://localhost:3000/', { allowPrivate: true })).toMatchObject({
        allowed: true,
      });
      expect(await checkUrl('http://127.0.0.1/', { allowPrivate: true })).toMatchObject({
        allowed: true,
        addresses: [{ address: '127.0.0.1', family: 4 }],
      });
      expect(await checkUrl('https://internal.example.com/', { allowPrivate: true })).toMatchObject(
        { allowed: true },
      );
    });

    it('still rejects bad schemes and credentials', async () => {
      expect(await checkUrl('file:///etc/passwd', { allowPrivate: true })).toEqual({
        allowed: false,
        reason: 'INVALID_SCHEME',
      });
      expect(await checkUrl('http://a:b@127.0.0.1/', { allowPrivate: true })).toEqual({
        allowed: false,
        reason: 'CREDENTIALS_NOT_ALLOWED',
      });
    });
  });

  it('defaults to blocking private addresses (SSRF_ALLOW_PRIVATE is off)', async () => {
    expect(await checkUrl('http://127.0.0.1/')).toEqual({
      allowed: false,
      reason: 'BLOCKED_ADDRESS',
    });
  });
});
