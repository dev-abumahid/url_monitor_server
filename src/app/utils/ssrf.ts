import dns, { type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { configs } from '../configs/index.js';

export const MAX_URL_LENGTH = 2048;
const DNS_TIMEOUT_MS = 5000;

export type TSsrfReason =
  | 'INVALID_URL'
  | 'URL_TOO_LONG'
  | 'INVALID_SCHEME'
  | 'CREDENTIALS_NOT_ALLOWED'
  | 'BLOCKED_ADDRESS'
  | 'DNS_FAILED';

export type TResolvedAddress = { address: string; family: 4 | 6 };

export type TSyntaxResult =
  | { allowed: true; url: URL; hostname: string }
  | { allowed: false; reason: TSsrfReason };

export type TSsrfResult =
  | { allowed: true; url: URL; hostname: string; addresses: TResolvedAddress[] }
  | { allowed: false; reason: TSsrfReason };

export type TSsrfOptions = {
  /** Development only: skip the private range check (`SSRF_ALLOW_PRIVATE`). */
  allowPrivate?: boolean;
  /**
   * Replaces the address blocklist. Only meant for tests that need a local
   * server on `127.0.0.1` while still proving that other addresses are blocked.
   */
  isBlocked?: (address: string) => boolean;
};

/** Safe to show to a user: never contains the resolved address. */
export const SSRF_REASON_MESSAGES: Record<TSsrfReason, string> = {
  INVALID_URL: 'Must be a valid URL',
  URL_TOO_LONG: `Must be at most ${MAX_URL_LENGTH} characters`,
  INVALID_SCHEME: 'Only http and https URLs are allowed',
  CREDENTIALS_NOT_ALLOWED: 'URLs must not contain a username or password',
  BLOCKED_ADDRESS: 'This URL points to a private or reserved network address',
  DNS_FAILED: 'The host name could not be resolved',
};

const IPV4_BLOCKED: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

const IPV6_BLOCKED: Array<[string, number]> = [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
];

const blockList = new net.BlockList();
for (const [network, prefix] of IPV4_BLOCKED) blockList.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of IPV6_BLOCKED) blockList.addSubnet(network, prefix, 'ipv6');

/**
 * `BlockList` also matches IPv4-mapped IPv6 addresses (`::ffff:127.0.0.1`)
 * against the IPv4 subnets, so they cannot be used to sneak past the list.
 */
export const isBlockedAddress = (address: string): boolean => {
  const family = net.isIP(address);
  if (family === 4) return blockList.check(address, 'ipv4');
  if (family === 6) return blockList.check(address, 'ipv6');
  return true;
};

const stripBrackets = (hostname: string): string =>
  hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;

const isLocalhostName = (hostname: string): boolean =>
  hostname === 'localhost' || hostname.endsWith('.localhost');

/** Scheme, credentials and length only. No DNS lookup. */
export const checkUrlSyntax = (input: string): TSyntaxResult => {
  if (input.length > MAX_URL_LENGTH) return { allowed: false, reason: 'URL_TOO_LONG' };

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { allowed: false, reason: 'INVALID_URL' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { allowed: false, reason: 'INVALID_SCHEME' };
  }
  if (url.username || url.password) {
    return { allowed: false, reason: 'CREDENTIALS_NOT_ALLOWED' };
  }

  // The WHATWG parser already normalizes decimal, octal and hex IPv4 forms.
  const hostname = stripBrackets(url.hostname).replace(/\.$/, '').toLowerCase();
  if (!hostname) return { allowed: false, reason: 'INVALID_URL' };

  return { allowed: true, url, hostname };
};

const lookupAll = async (hostname: string): Promise<TResolvedAddress[]> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('DNS lookup timed out')), DNS_TIMEOUT_MS);
  });

  try {
    const results = await Promise.race([
      dns.promises.lookup(hostname, { all: true, verbatim: true }),
      timeout,
    ]);
    return results.map(({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }));
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Full check: syntax, then resolve the host and verify **every** address. A host
 * with one public and one private address is blocked.
 */
export const checkUrl = async (
  input: string,
  { allowPrivate = configs.ssrf.allow_private, isBlocked = isBlockedAddress }: TSsrfOptions = {},
): Promise<TSsrfResult> => {
  const syntax = checkUrlSyntax(input);
  if (!syntax.allowed) return syntax;

  const { url, hostname } = syntax;

  if (!allowPrivate && isBlocked === isBlockedAddress && isLocalhostName(hostname)) {
    return { allowed: false, reason: 'BLOCKED_ADDRESS' };
  }

  let addresses: TResolvedAddress[];
  const literalFamily = net.isIP(hostname);
  if (literalFamily) {
    addresses = [{ address: hostname, family: literalFamily === 6 ? 6 : 4 }];
  } else {
    try {
      addresses = await lookupAll(hostname);
    } catch {
      return { allowed: false, reason: 'DNS_FAILED' };
    }
  }

  if (!addresses.length) return { allowed: false, reason: 'DNS_FAILED' };

  if (!allowPrivate && addresses.some(({ address }) => isBlocked(address))) {
    return { allowed: false, reason: 'BLOCKED_ADDRESS' };
  }

  return { allowed: true, url, hostname, addresses };
};

export type TValidatedTarget = Extract<TSsrfResult, { allowed: true }>;

type TLookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * A `lookup` for `http.request` that never touches DNS: it only ever answers
 * with the addresses that passed the SSRF check, which closes the rebinding gap
 * between validating a host and connecting to it.
 */
export const createPinnedLookup = (addresses: TResolvedAddress[]) => {
  if (!addresses.length) throw new Error('A pinned lookup needs at least one address');

  return (_hostname: string, options: dns.LookupOptions, callback: TLookupCallback): void => {
    const wanted = options.family === 4 || options.family === 6 ? options.family : undefined;
    const candidates = wanted ? addresses.filter(({ family }) => family === wanted) : addresses;

    if (!candidates.length) {
      const error: NodeJS.ErrnoException = new Error('No validated address for this family');
      error.code = 'ENOTFOUND';
      callback(error, '', 0);
      return;
    }

    if (options.all) {
      callback(null, candidates);
    } else {
      callback(null, candidates[0].address, candidates[0].family);
    }
  };
};

export type TPinnedRequestOptions = Omit<
  https.RequestOptions,
  'host' | 'hostname' | 'port' | 'path' | 'protocol' | 'lookup' | 'agent' | 'auth'
>;

/**
 * Opens a request to a validated target. The URL host is still used for the
 * `Host` header and for TLS (SNI and certificate verification), only the
 * connection itself is pinned to the validated addresses.
 */
export const openPinnedRequest = (
  target: TValidatedTarget,
  options: TPinnedRequestOptions = {},
): http.ClientRequest => {
  const { url, hostname, addresses } = target;
  const client = url.protocol === 'https:' ? https : http;

  return client.request({
    ...options,
    protocol: url.protocol,
    hostname,
    port: url.port || undefined,
    path: `${url.pathname}${url.search}`,
    lookup: createPinnedLookup(addresses) as unknown as http.RequestOptions['lookup'],
    agent: false,
  });
};
