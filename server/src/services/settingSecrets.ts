import settingsRepo from '../db/repositories/settings';
import type { SettingInput } from '../types';
import { isSameServer } from './connection';
import { isEnvManaged } from './envSettings';
import { ARR_TYPES, instancesSettingKey, parseAdditionalInstances, type StoredArrInstance } from './arrInstances';

/**
 * Saved keys, tokens and webhook links.
 *
 * They never leave Prunerr once saved: the API answers with SECRET_MASK in
 * their place, and exports and backups leave them out. A form sends the mask
 * back to say "keep what is saved".
 *
 * A saved secret is also only ever used with the address it was saved for.
 * Otherwise anyone who can change an address could have Prunerr send the
 * secret to a server of their own.
 */
export const SECRET_MASK = '••••••••';

const API_KEY = 'api_key';
const DISCORD_KEY = 'notifications_discordWebhook';
const WEBHOOKS_KEY = 'webhooks_targets';
const SECRET_FIELDS = ['apiKey', 'token', 'api_key'];

const SERVICE_LABELS: Record<string, string> = {
  plex: 'Plex',
  jellyfin: 'Jellyfin/Emby',
  emby: 'Emby',
  tautulli: 'Tautulli',
  tracearr: 'Tracearr',
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  overseerr: 'Overseerr',
  unraid: 'Unraid',
};

const SERVICE_KEY = new RegExp(`^(${Object.keys(SERVICE_LABELS).join('|')})_(url|${SECRET_FIELDS.join('|')})$`);

type Stored = (key: string) => string | null;

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

type Webhook = Record<string, unknown> & { id?: unknown; name?: unknown; url?: unknown; secret?: unknown };

function parseWebhooks(value: string | null): Webhook[] {
  try {
    const list: unknown = JSON.parse(value || '[]');
    return Array.isArray(list) ? list.filter((entry) => entry && typeof entry === 'object') : [];
  } catch {
    return [];
  }
}

function webhookHeaders(webhook: Webhook): Array<{ name: string; value: string }> {
  const headers = webhook['headers'];
  if (!Array.isArray(headers)) return [];
  return headers
    .filter((header) => header && typeof header === 'object')
    .map((header) => ({ name: String(header.name ?? ''), value: String(header.value ?? '') }));
}

/** The host stays readable. The rest often is the secret, like /api/webhook/<id>. */
function maskWebhookUrl(url: unknown): string {
  if (typeof url !== 'string' || !url) return '';
  try {
    const { protocol, host, origin, username, password, pathname, search, hash } = new URL(url);
    const plain = !username && !password && pathname === '/' && !search && !hash && origin !== 'null';
    return plain ? url : `${protocol}//${host}/${SECRET_MASK}`;
  } catch {
    return SECRET_MASK;
  }
}

function maskWebhook(webhook: Webhook): Webhook {
  return {
    ...webhook,
    url: maskWebhookUrl(webhook.url),
    ...(webhook.secret ? { secret: SECRET_MASK } : {}),
    ...(webhook['headers'] === undefined
      ? {}
      : { headers: webhookHeaders(webhook).map(({ name, value }) => ({ name, value: value && SECRET_MASK })) }),
  };
}

function stripWebhook(webhook: Webhook): Webhook {
  const { secret, ...rest } = webhook;
  const masked = maskWebhookUrl(webhook.url);
  return {
    ...rest,
    url: masked === webhook.url ? masked : '',
    // Kept as an empty field, so an import can tell that there was one.
    ...(secret ? { secret: '' } : {}),
    ...(webhook['headers'] === undefined
      ? {}
      : { headers: webhookHeaders(webhook).map(({ name }) => ({ name, value: '' })) }),
  };
}

/**
 * Fill the saved parts back in. `missing` is what stands for "not included".
 * Returns whether something couldn't be filled in; those parts end up empty.
 */
function fillWebhook(webhook: Webhook, saved: Webhook | undefined, missing: (value: unknown) => boolean): { webhook: Webhook; incomplete: boolean } {
  const keepsUrl = Boolean(saved?.url) && (missing(webhook.url) || webhook.url === maskWebhookUrl(saved?.url) || webhook.url === saved?.url);
  const url = keepsUrl ? saved!.url : webhook.url;
  const urlLost = !keepsUrl && (missing(url) || String(url).includes(SECRET_MASK));
  let incomplete = urlLost;

  const fill = (value: unknown, from: unknown): unknown => {
    if (value === undefined || !missing(value)) return value;
    if (keepsUrl && from) return from;
    incomplete = true;
    return '';
  };

  const savedHeaders = saved ? webhookHeaders(saved) : [];
  const headers = webhookHeaders(webhook).map(({ name, value }, index) => {
    const matches = (header?: { name: string }) => header?.name.trim().toLowerCase() === name.trim().toLowerCase();
    const from = matches(savedHeaders[index]) ? savedHeaders[index] : savedHeaders.find(matches);
    return { name, value: String(fill(value, from?.value)) };
  });
  return {
    webhook: {
      ...webhook,
      url: urlLost ? '' : url,
      ...(webhook.secret === undefined ? {} : { secret: fill(webhook.secret, saved?.secret) }),
      ...(webhook['headers'] === undefined ? {} : { headers }),
    },
    incomplete,
  };
}

/** A submitted webhook with its saved parts filled in, or null when they can't be used. */
export function completeWebhook(webhook: Webhook): Webhook | null {
  const saved = parseWebhooks(settingsRepo.getValue(WEBHOOKS_KEY)).find((entry) => entry.id && entry.id === webhook.id);
  const filled = fillWebhook(webhook, saved, (value) => value === SECRET_MASK);
  return filled.incomplete ? null : filled.webhook;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function isSecretKey(key: string): boolean {
  const service = SERVICE_KEY.exec(key);
  return key === API_KEY || key === DISCORD_KEY || Boolean(service && service[2] !== 'url');
}

function arrTypeOf(key: string) {
  return ARR_TYPES.find((type) => instancesSettingKey(type) === key);
}

/** A setting's value as the API may show it. */
export function maskSetting(key: string, value: string): string {
  if (isSecretKey(key)) return value && SECRET_MASK;
  const type = arrTypeOf(key);
  if (type) {
    return JSON.stringify(parseAdditionalInstances(value, type).map((i) => ({ ...i, apiKey: i.apiKey && SECRET_MASK })));
  }
  if (key === WEBHOOKS_KEY) return JSON.stringify(parseWebhooks(value).map(maskWebhook));
  return value;
}

/** A setting's value for an export or backup, or null when it has to stay out. */
export function stripSetting(key: string, value: string): string | null {
  if (isSecretKey(key)) return null;
  const type = arrTypeOf(key);
  if (type) return JSON.stringify(parseAdditionalInstances(value, type).map((i) => ({ ...i, apiKey: '' })));
  if (key === WEBHOOKS_KEY) return JSON.stringify(parseWebhooks(value).map(stripWebhook));
  return value;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export interface ResolvedWrites {
  writes: SettingInput[];
  deletes: string[];
  /** Connections whose secret has to be entered (again). */
  needed: string[];
}

export interface ResolveOptions {
  /**
   * For an import or restore, which leave secrets out: a missing one counts as
   * "keep what is saved", and one that can't be kept is dropped.
   */
  fromFile?: boolean;
  /** What was saved before, if not what is in the database now. */
  stored?: Stored;
}

/**
 * Turn submitted settings into what to save, with masks replaced by what they
 * stand for. Unless `fromFile` is set, nothing should be saved while `needed`
 * isn't empty.
 */
export function resolveWrites(submitted: SettingInput[], options: ResolveOptions = {}): ResolvedWrites {
  const { fromFile = false, stored = (key) => settingsRepo.getValue(key) } = options;
  const missing = (value: unknown) => value === SECRET_MASK || (fromFile && !value);
  const writes = new Map<string, string>();
  const deletes = new Set<string>();
  const needed: string[] = [];
  const given = new Map(submitted.map(({ key, value }) => [key, value]));
  const services = new Set<string>();

  for (const [key, value] of given) {
    const service = SERVICE_KEY.exec(key)?.[1];
    const type = arrTypeOf(key);
    if (service) {
      services.add(service);
    } else if (type) {
      const saved = new Map(parseAdditionalInstances(stored(key), type).map((i) => [i.id, i]));
      const complete = (instance: StoredArrInstance): StoredArrInstance => {
        if (!missing(instance.apiKey)) return instance;
        const from = saved.get(instance.id);
        if (from?.apiKey && isSameServer(from.url, instance.url)) return { ...instance, apiKey: from.apiKey };
        if (instance.url || instance.apiKey) needed.push(instance.name || SERVICE_LABELS[type]!);
        return { ...instance, apiKey: '' };
      };
      writes.set(key, JSON.stringify(parseAdditionalInstances(value, type).map(complete)));
    } else if (key === WEBHOOKS_KEY) {
      const saved = parseWebhooks(stored(key));
      const list = parseWebhooks(value).map((webhook) => {
        const filled = fillWebhook(webhook, saved.find((entry) => entry.id && entry.id === webhook.id), missing);
        if (filled.incomplete) needed.push(String(webhook.name || 'Webhook'));
        return filled.webhook;
      });
      writes.set(key, JSON.stringify(list));
    } else if (key === DISCORD_KEY) {
      if (!missing(value)) writes.set(key, value);
    } else {
      writes.set(key, value);
    }
  }

  // An import only changes what is in the file; a restore starts from nothing.
  if (fromFile && !writes.has(DISCORD_KEY)) {
    const discord = stored(DISCORD_KEY);
    if (discord) writes.set(DISCORD_KEY, discord);
    else if (given.get('notifications_discordEnabled') === 'true') needed.push('Discord');
  }

  for (const service of services) {
    const urlKey = `${service}_url`;
    const savedUrl = stored(urlKey);
    const url = given.get(urlKey) ?? savedUrl;
    if (given.has(urlKey)) writes.set(urlKey, given.get(urlKey)!);

    // An address that was never filled in can be added to a saved key. One
    // that is cleared takes its key along, or that would be a way around this.
    const usable = !savedUrl || isSameServer(savedUrl, url) || savedUrl === url;
    let credentials = 0;
    let blocked = false;
    for (const field of SECRET_FIELDS) {
      const key = `${service}_${field}`;
      // The environment's own key stays, whatever is submitted.
      const fromEnv = isEnvManaged(key);
      const value = fromEnv ? undefined : given.get(key);
      const saved = stored(key);
      if (value !== undefined && !missing(value)) {
        writes.set(key, value);
        if (value) credentials++;
      } else if (saved && url && usable) {
        credentials++;
        if (fromFile) writes.set(key, saved);
      } else if (saved && fromEnv && savedUrl) {
        writes.set(urlKey, savedUrl);
        blocked = true;
      } else if (saved) {
        deletes.add(key);
        if (url) blocked = true;
      } else if (value === SECRET_MASK) {
        blocked = true;
      }
    }
    if (blocked || (fromFile && url && credentials === 0)) needed.push(SERVICE_LABELS[service]!);
  }

  return {
    writes: [...writes].map(([key, value]) => ({ key, value })),
    deletes: [...deletes],
    needed: [...new Set(needed)],
  };
}

/** The settings that go along when this one is deleted. */
export function deletedWith(key: string): string[] {
  const match = SERVICE_KEY.exec(key);
  return match?.[2] === 'url' ? SECRET_FIELDS.map((field) => `${match[1]}_${field}`) : [];
}

/**
 * The credential to test a connection with: the one submitted, or the saved
 * one when `url` is the address it was saved for. `id` names an additional
 * Sonarr/Radarr instance.
 */
export function credentialForTest(service: string, field: 'apiKey' | 'token', url: string, submitted: unknown, id?: unknown): string | null {
  if (typeof submitted === 'string' && submitted && submitted !== SECRET_MASK) return submitted;
  const type = ARR_TYPES.find((arr) => arr === service);
  if (type && id) {
    const saved = parseAdditionalInstances(settingsRepo.getValue(instancesSettingKey(type)), type).find((i) => i.id === id);
    return saved && isSameServer(saved.url, url) ? saved.apiKey : null;
  }
  const prefix = service === 'emby' ? 'jellyfin' : service;
  return isSameServer(settingsRepo.getValue(`${prefix}_url`), url) ? settingsRepo.getValue(`${prefix}_${field}`) : null;
}
