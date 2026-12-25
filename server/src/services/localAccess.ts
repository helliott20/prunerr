import fs from 'fs';
import os from 'os';
import { BlockList, isIP } from 'net';
import type { Request } from 'express';
import { getDatabase } from '../db';
import { isConfigFromEnv } from './envSettings';

/**
 * Who gets in without a password.
 *
 * `local` (the default) lets devices on the listed networks in and asks
 * everyone else for the password. `always` asks everyone.
 */
export type PasswordMode = 'local' | 'always';

export interface AccessRule {
  mode: PasswordMode;
  networks: string[];
}

/**
 * Private ranges only. 100.64.0.0/10 is left out even though Tailscale uses it:
 * internet providers do too, so an address there can be a stranger.
 */
export const DEFAULT_NETWORKS = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '169.254.0.0/16',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
];

const MAX_NETWORKS = 50;

// ---------------------------------------------------------------------------
// The saved rule
// ---------------------------------------------------------------------------

/** The rule chosen in the UI, or null when nobody has chosen yet. */
function savedRule(): AccessRule | null {
  const row = getDatabase()
    .prepare<[], { mode: string; networks: string }>('SELECT mode, networks FROM auth_access WHERE id = 1')
    .get();
  return row
    ? { mode: row.mode === 'local' ? 'local' : 'always', networks: JSON.parse(row.networks) as string[] }
    : null;
}

/** What each environment variable decides, if it is set. Throws when it makes no sense. */
export function accessFromEnv(): Partial<AccessRule> {
  const rule: Partial<AccessRule> = {};
  const ask = process.env['PRUNERR_ASK_PASSWORD']?.trim().toLowerCase();
  if (ask) {
    if (ask !== 'outside' && ask !== 'everywhere') {
      throw new Error('PRUNERR_ASK_PASSWORD must be "outside" or "everywhere"');
    }
    rule.mode = ask === 'outside' ? 'local' : 'always';
  }
  const networks = process.env['PRUNERR_LOCAL_NETWORKS']?.trim();
  if (networks) {
    const parsed = parseNetworks(networks.split(/[\s,]+/).filter(Boolean));
    if ('invalid' in parsed) {
      throw new Error(`PRUNERR_LOCAL_NETWORKS has an entry that isn't a usable network: "${parsed.invalid}"`);
    }
    rule.networks = parsed.networks;
  }
  return rule;
}

/** The rule in force: the environment first, then the UI, then the default. */
export function getAccessRule(): AccessRule {
  return { mode: 'local', networks: DEFAULT_NETWORKS, ...savedRule(), ...accessFromEnv() };
}

export function isAccessChosen(): boolean {
  return accessFromEnv().mode !== undefined || savedRule() !== null;
}

/** Whether this install is run from environment variables rather than the UI. */
export function usesEnv(): boolean {
  return isConfigFromEnv() || Boolean(process.env['PRUNERR_PASSWORD']);
}

/**
 * For such an install, the variables that would put a choice made in the UI
 * into the environment. Prunerr can't change its own container, so it asks.
 */
export function envStillNeeded(): string[] {
  const saved = savedRule();
  if (!saved || !usesEnv()) return [];
  const env = accessFromEnv();
  const { mode, networks } = getAccessRule();
  const lines: string[] = [];
  if (!env.mode) lines.push(`PRUNERR_ASK_PASSWORD=${mode === 'always' ? 'everywhere' : 'outside'}`);
  if (!env.networks && mode === 'local' && networks.join() !== DEFAULT_NETWORKS.join()) {
    lines.push(`PRUNERR_LOCAL_NETWORKS=${networks.join(',')}`);
  }
  return lines;
}

export function saveAccessRule(rule: AccessRule): void {
  getDatabase()
    .prepare(
      `INSERT INTO auth_access (id, mode, networks) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET mode = excluded.mode, networks = excluded.networks`
    )
    .run(rule.mode, JSON.stringify(rule.networks));
}

function parseNetwork(value: string): { address: string; prefix: number; bits: number } | null {
  const match = /^([0-9a-f.:]+)(?:\/(\d{1,3}))?$/i.exec(value);
  const address = match?.[1] ?? '';
  const version = isIP(address);
  if (!version) return null;
  const bits = version === 4 ? 32 : 128;
  const prefix = match?.[2] === undefined ? bits : Number(match[2]);
  // Anything wider than the widest private range would take in the internet.
  const widest = version === 4 ? 8 : 7;
  return prefix >= widest && prefix <= bits ? { address, prefix, bits } : null;
}

/** The cleaned-up list, or the first entry that isn't a usable network. */
export function parseNetworks(values: unknown): { networks: string[] } | { invalid: string } {
  if (!Array.isArray(values) || values.length > MAX_NETWORKS) return { invalid: '' };
  const networks = new Set<string>();
  for (const value of values) {
    const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
    const parsed = parseNetwork(text);
    if (!parsed) return { invalid: text.slice(0, 60) };
    networks.add(`${parsed.address}/${parsed.prefix}`);
  }
  return networks.size > 0 ? { networks: [...networks] } : { invalid: '' };
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

/** Drops the IPv4-in-IPv6 prefix and the zone, or returns null if not an IP. */
function normalizeAddress(value: string | undefined): string | null {
  const address = (value ?? '').trim().toLowerCase().replace(/%.*$/, '').replace(/^::ffff:(?=\d+\.)/, '');
  return isIP(address) ? address : null;
}

function isInNetworks(address: string, networks: string[]): boolean {
  const list = new BlockList();
  for (const network of networks) {
    const parsed = parseNetwork(network);
    if (parsed) list.addSubnet(parsed.address, parsed.prefix, parsed.bits === 32 ? 'ipv4' : 'ipv6');
  }
  return list.check(address, isIP(address) === 4 ? 'ipv4' : 'ipv6');
}

/** Default gateways from the kernel's route tables. Empty outside Linux. */
export function parseGateways(ipv4Routes: string, ipv6Routes: string): string[] {
  const gateways: string[] = [];
  for (const line of ipv4Routes.split('\n')) {
    const [, destination, gateway] = line.trim().split(/\s+/);
    if (destination === '00000000' && gateway && gateway !== '00000000') {
      gateways.push((gateway.match(/../g) ?? []).reverse().map((byte) => parseInt(byte, 16)).join('.'));
    }
  }
  for (const line of ipv6Routes.split('\n')) {
    const [destination, prefix, , , gateway] = line.trim().split(/\s+/);
    if (/^0{32}$/.test(destination ?? '') && prefix === '00' && gateway && !/^0{32}$/.test(gateway)) {
      gateways.push((gateway.match(/.{4}/g) ?? []).join(':'));
    }
  }
  return gateways;
}

const RELAY_CACHE_MS = 60_000;
let relayCache: { list: BlockList; expiresAt: number } | null = null;

/**
 * Addresses that can stand in for anyone: the default gateway and this
 * machine's own. Docker Desktop, Docker's port proxy, rootless containers and
 * some routers replace a visitor's address with one of them, so a connection
 * from there may have come from the internet.
 */
function relayAddresses(now: number = Date.now()): BlockList {
  if (relayCache && relayCache.expiresAt > now) return relayCache.list;
  const read = (file: string) => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  };
  const own = Object.values(os.networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .filter((entry) => !entry.internal)
    .map((entry) => entry.address);
  const list = new BlockList();
  for (const value of [...own, ...parseGateways(read('/proc/net/route'), read('/proc/net/ipv6_route'))]) {
    const address = normalizeAddress(value);
    if (address) list.addAddress(address, isIP(address) === 4 ? 'ipv4' : 'ipv6');
  }
  relayCache = { list, expiresAt: now + RELAY_CACHE_MS };
  return list;
}

function isRelay(address: string): boolean {
  return relayAddresses().check(address, isIP(address) === 4 ? 'ipv4' : 'ipv6');
}

/** On a listed network. A relay address counts only when listed by itself. */
function isTrustedAddress(value: string | undefined, networks: string[]): boolean {
  const address = normalizeAddress(value);
  if (!address) return false;
  const single = networks.filter((network) => {
    const parsed = parseNetwork(network);
    return parsed?.prefix === parsed?.bits;
  });
  return isInNetworks(address, isRelay(address) ? single : networks);
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

const LOCAL_SUFFIXES = ['.local', '.localhost', '.lan', '.home', '.internal', '.home.arpa'];

/**
 * Whether the browser opened Prunerr by a private address or a name that only
 * means something on a private network. A website can point its own domain at a
 * LAN address (DNS rebinding) and would then pass every other check here.
 */
export function isLocalHost(hostHeader: string | undefined, networks: string[]): boolean {
  let host: string;
  try {
    host = new URL(`http://${hostHeader ?? ''}`).hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  } catch {
    return false;
  }
  if (isIP(host)) return isInNetworks(host, [...DEFAULT_NETWORKS, ...networks]);
  return !host.includes('.') || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/** Headers in which a proxy or tunnel names the visitor it is passing on. */
const VISITOR_HEADERS = ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'x-client-ip'];
/** Headers that show there is a proxy, without naming the visitor. */
const PROXY_HEADERS = ['forwarded', 'via', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-forwarded-server'];

/**
 * Whether a request came straight from a listed network.
 *
 * Forwarding headers can only take access away: every address they name must
 * be on a listed network as well as the connection itself, so adding a false
 * one gains nothing.
 */
export function isLocalRequest(req: Request, networks: string[]): boolean {
  if (!isTrustedAddress(req.socket.remoteAddress, networks)) return false;

  const visitors = VISITOR_HEADERS.flatMap((name) => {
    const value = req.headers[name];
    return value === undefined ? [] : String(value).split(',');
  });
  if (visitors.some((address) => !isTrustedAddress(address, networks))) return false;
  if (visitors.length === 0 && PROXY_HEADERS.some((name) => req.headers[name] !== undefined)) return false;

  const forwardedHost = req.headers['x-forwarded-host'];
  if (forwardedHost !== undefined && !isLocalHost(String(forwardedHost), networks)) return false;
  return isLocalHost(req.headers.host, networks);
}

/** Whether this request may skip the password under the saved rule. */
export function hasLocalAccess(req: Request): boolean {
  const { mode, networks } = getAccessRule();
  return mode === 'local' && isLocalRequest(req, networks);
}

/** The address Prunerr sees for this request, for the UI to show. */
export function clientAddress(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').pop();
  return normalizeAddress(forwarded) ?? normalizeAddress(req.socket.remoteAddress) ?? '';
}
