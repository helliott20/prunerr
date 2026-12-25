import { describe, it, expect, beforeAll, vi } from 'vitest';
import os from 'os';
import type { Request } from 'express';

vi.mock('../../db', () => ({ getDatabase: vi.fn() }));

import { DEFAULT_NETWORKS, TAILSCALE_NETWORKS, connectionTrust, isLocalRequest, parseGateways, parseNetworks } from '../localAccess';

const OWN_ADDRESS = '172.29.0.9';

beforeAll(() => {
  vi.spyOn(os, 'networkInterfaces').mockReturnValue({
    eth0: [{ address: OWN_ADDRESS, internal: false } as os.NetworkInterfaceInfo],
  });
});

function request(remoteAddress: string, headers: Record<string, string> = {}): Request {
  return { socket: { remoteAddress }, headers: { host: 'tower:3000', ...headers } } as unknown as Request;
}

const isLocal = (address: string, headers?: Record<string, string>, networks = DEFAULT_NETWORKS) =>
  isLocalRequest(request(address, headers), networks);

describe('where a request comes from', () => {
  it.each([
    ['127.0.0.1', true],
    ['10.1.2.3', true],
    ['172.20.0.3', true],
    ['192.168.1.50', true],
    ['::ffff:192.168.1.50', true],
    ['::1', true],
    ['fd00::5', true],
    ['fe80::5%eth0', true],
    ['172.32.0.1', false],
    ['192.169.0.1', false],
    ['100.101.102.103', false], // Tailscale, and also internet providers
    ['8.8.8.8', false],
    ['::ffff:8.8.8.8', false],
    ['2001:db8::1', false],
    ['', false],
  ])('%s is local by default: %s', (address, expected) => {
    expect(isLocal(address)).toBe(expected);
  });

  it('follows the saved networks', () => {
    expect(isLocal('192.168.1.50', {}, ['192.168.1.0/24'])).toBe(true);
    expect(isLocal('192.168.2.50', {}, ['192.168.1.0/24'])).toBe(false);
    expect(isLocal('2001:db8:1::5', { host: '[2001:db8:1::2]:3000' }, ['2001:db8:1::/48'])).toBe(true);
  });

  it('does not trust an address that may stand in for an outside visitor, unless listed by itself', () => {
    expect(isLocal(OWN_ADDRESS)).toBe(false);
    expect(isLocal(`::ffff:${OWN_ADDRESS}`)).toBe(false);
    expect(isLocal('192.168.1.2', { 'x-forwarded-for': OWN_ADDRESS })).toBe(false);
    expect(isLocal(OWN_ADDRESS, {}, [...DEFAULT_NETWORKS, `${OWN_ADDRESS}/32`])).toBe(true);
  });
});

describe('behind a proxy or tunnel on the local network', () => {
  it.each([
    [{ 'x-forwarded-for': '192.168.1.50' }, true],
    [{ 'x-forwarded-for': '192.168.1.50, 192.168.1.3', 'x-forwarded-proto': 'http' }, true],
    [{ 'x-forwarded-for': '203.0.113.9' }, false],
    [{ 'x-forwarded-for': '192.168.1.50, 203.0.113.9' }, false], // visitor sent the first one
    [{ 'x-forwarded-for': '203.0.113.9, 192.168.1.3' }, false],
    [{ 'x-forwarded-for': '' }, false],
    [{ 'x-forwarded-for': 'unknown' }, false],
    [{ 'x-real-ip': '203.0.113.9' }, false],
    [{ 'x-forwarded-for': '192.168.1.50', 'cf-connecting-ip': '203.0.113.9' }, false],
    [{ forwarded: 'for=192.168.1.50' }, false],
    [{ 'x-forwarded-proto': 'https' }, false],
    [{ via: '1.1 proxy' }, false],
    [{ 'x-forwarded-for': '192.168.1.50', 'x-forwarded-host': 'prunerr.example.com' }, false],
  ])('%o is local: %s', (headers, expected) => {
    expect(isLocal('192.168.1.2', headers as Record<string, string>)).toBe(expected);
  });
});

describe('the address the browser opened', () => {
  it.each([
    ['192.168.1.5:3000', true],
    ['[::1]:3000', true],
    ['[fd00::1]:3000', true],
    ['localhost:3000', true],
    ['tower', true],
    ['tower.local:3000', true],
    ['8.8.8.8:3000', false],
    ['[2001:db8::1]:3000', false],
    ['prunerr.example.com', false], // also a website rebinding its own domain
    ['192.168.1.5.evil.example', false],
    ['tower.local.evil.example', false],
    ['', false],
  ])('%s is local: %s', (host, expected) => {
    expect(isLocal('192.168.1.50', { host })).toBe(expected);
  });
});

describe('what a connection needs to be let in', () => {
  const trust = (address: string, headers?: Record<string, string>, networks = DEFAULT_NETWORKS) =>
    connectionTrust(request(address, headers), networks);

  it.each([
    ['100.101.102.103', {}, ['tailscale'], TAILSCALE_NETWORKS],
    ['fd7a:115c:a1e0::5', { host: '[fd7a:115c:a1e0::2]:3000' }, [], []], // within fc00::/7 already
    [OWN_ADDRESS, {}, ['hidden'], [`${OWN_ADDRESS}/32`]],
    [OWN_ADDRESS, { host: '100.64.0.2:3000' }, ['hidden'], [`${OWN_ADDRESS}/32`]],
    ['192.168.1.5', { host: 'tower.hs.example.com:3000' }, ['name'], ['tower.hs.example.com']],
  ])('%s %o', (address, headers, kinds, networks) => {
    const found = trust(address, headers as Record<string, string>)!;
    expect(found).toEqual({ kinds, networks });
    if (!('host' in headers) || kinds[0] === 'name') {
      expect(isLocal(address, headers as Record<string, string>, [...DEFAULT_NETWORKS, ...networks])).toBe(true);
    }
  });

  it('offers the network around an address when the list is narrower', () => {
    expect(trust('192.168.2.50', {}, ['192.168.1.0/24'])).toEqual({ kinds: ['network'], networks: ['192.168.2.0/24'] });
    expect(trust('fd00::1:2:3', {}, ['192.168.1.0/24'])).toEqual({ kinds: ['network'], networks: ['fd00:0:0:0::/64'] });
  });

  it.each([
    ['8.8.8.8', {}],
    ['192.168.1.2', { 'x-forwarded-for': '8.8.8.8' }],
    ['192.168.1.2', { 'x-forwarded-proto': 'https' }],
    ['192.168.1.2', { host: '8.8.8.8' }],
  ])('offers nothing to %s %o', (address, headers) => {
    expect(trust(address, headers as Record<string, string>)).toBeNull();
  });
});

describe('parseNetworks', () => {
  it('takes names and the short words', () => {
    expect(parseNetworks(['Tower.HS.example.com', 'tailscale'])).toEqual({
      networks: ['tower.hs.example.com', ...TAILSCALE_NETWORKS],
    });
    expect(parseNetworks(['private'])).toEqual({ networks: DEFAULT_NETWORKS });
  });

  it('cleans up the list', () => {
    expect(parseNetworks([' 192.168.1.0/24', '10.0.0.5', '10.0.0.5/32', 'FD00::/8'])).toEqual({
      networks: ['192.168.1.0/24', '10.0.0.5/32', 'fd00::/8'],
    });
    expect(parseNetworks(DEFAULT_NETWORKS)).toEqual({ networks: DEFAULT_NETWORKS });
  });

  it.each([['0.0.0.0/0'], ['1.0.0.0/7'], ['::/0'], ['2000::/3'], ['192.168.1.0/33'], ['192.168.1'], ['tower'], ['*.example.com'], ['a..com'], ['constructor'], ['']])(
    'refuses %s',
    (value) => {
      expect(parseNetworks(['10.0.0.0/8', value])).toEqual({ invalid: value });
    }
  );

  it('refuses an empty list or something else', () => {
    expect(parseNetworks([])).toHaveProperty('invalid');
    expect(parseNetworks('10.0.0.0/8')).toHaveProperty('invalid');
    expect(parseNetworks([5])).toHaveProperty('invalid');
  });
});

it('reads default gateways from the route tables', () => {
  const ipv4 = 'Iface\tDestination\tGateway\neth0\t00000000\t010011AC\t0003\neth0\t000011AC\t00000000\t0001\n';
  const zeros = '0'.repeat(32);
  const ipv6 = `${zeros} 00 ${zeros} 00 fd000000000000000000000000000001 00000400 eth0\n${zeros} 00 ${zeros} 00 ${zeros} ffffffff lo\n`;
  expect(parseGateways(ipv4, ipv6)).toEqual(['172.17.0.1', 'fd00:0000:0000:0000:0000:0000:0000:0001']);
  expect(parseGateways('', '')).toEqual([]);
});
