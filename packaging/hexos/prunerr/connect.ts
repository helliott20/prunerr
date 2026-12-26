// Type imports only: each script is compiled standalone, so runtime imports of sibling files wouldn't resolve.
import { readFileSync } from "node:fs";

import type { ContextMount, HookContext, HookInputDeclaration } from "../_lib/hook_context";

/**
 * Connects Prunerr to the apps it reads and acts through: Sonarr and Radarr (connect-sonarr,
 * connect-radarr, each copy), a media server (connect-plex, connect-jellyfin, connect-emby), Seerr
 * (connect-seerr) and Tautulli (connect-tautulli). Every link finds the other app's address and key
 * itself, asks Prunerr to test them from its own container, and saves them in Prunerr's settings
 * with the same request its Settings page sends (PUT /api/settings), signed with the API key the
 * install script gives Prunerr (PRUNERR_API_KEY).
 *
 * Keys are read where each app keeps them: an *arr's config.xml, Plex's Preferences.xml, Seerr's
 * settings.json and Tautulli's config.ini. Jellyfin and Emby keep theirs in a database, so their
 * links sign in as an administrator and make a key named Prunerr, as their own dashboards do. One
 * already made is used again.
 *
 * A link never takes over something the owner set up by hand. A Sonarr or Radarr Prunerr already
 * knows (same address or key) is updated where it is; a first copy fills Prunerr's main slot only
 * while that slot is empty, and anything else joins as an extra instance. Prunerr talks to one media
 * server, so a link to a second kind asks before it switches. A run again puts back the address and
 * key and changes nothing else.
 */

type ArrId = "sonarr" | "radarr";
type MediaServerId = "plex" | "jellyfin" | "emby";

const NAMES: Record<ArrId | MediaServerId | "seerr" | "tautulli", string> = {
  sonarr: "Sonarr",
  radarr: "Radarr",
  plex: "Plex",
  jellyfin: "Jellyfin",
  emby: "Emby",
  seerr: "Seerr",
  tautulli: "Tautulli",
};

/** The name Jellyfin and Emby show for the key this link makes. */
const KEY_APP_NAME = "Prunerr";

// --- Prunerr's own API ---------------------------------------------------------

interface ServiceSettings {
  url?: string;
  apiKey?: string;
  token?: string;
  name?: string;
}

interface ArrInstance {
  id: string;
  name: string;
  url: string;
  apiKey: string;
  enabled?: boolean;
}

/** What GET /api/settings answers, as far as a link reads it. */
interface PrunerrSettings {
  mediaServerType?: MediaServerId;
  services?: Partial<Record<string, ServiceSettings>>;
  arrInstances?: Partial<Record<ArrId, ArrInstance[]>>;
  envManaged?: string[];
}

/** An env entry anywhere in the app's values, as the chart nests them. */
function findEnv(values: unknown, name: string): string | undefined {
  if (Array.isArray(values)) {
    for (const entry of values) {
      const found = findEnv(entry, name);
      if (found) return found;
    }
  } else if (values && typeof values === "object") {
    const record = values as Record<string, unknown>;
    if (record.name === name && typeof record.value === "string" && record.value) return record.value;
    for (const value of Object.values(record)) {
      const found = findEnv(value, name);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * Prunerr's API key. The install script sets PRUNERR_API_KEY to a secret HexOS generates and keeps
 * across updates, because Prunerr 1.11+ asks for a key from anything outside the local network, and
 * HexOS can reach it through Docker's gateway, which doesn't count as local. Undefined on a box
 * whose HexOS can't read app values, or an install from before the variable: the request then goes
 * without one and works only where Prunerr counts HexOS as local.
 */
const apiKeys = new WeakMap<object, string | undefined>();
async function prunerrKey(ctx: HookContext): Promise<string | undefined> {
  if (apiKeys.has(ctx)) return apiKeys.get(ctx);
  const values = typeof ctx.getAppValues === "function" ? await ctx.getAppValues().catch(() => undefined) : undefined;
  const key = findEnv(values, "PRUNERR_API_KEY");
  apiKeys.set(ctx, key);
  return key;
}

/** One request to Prunerr's API, with its key when HexOS has one. */
async function prunerr<T>(ctx: HookContext, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const key = await prunerrKey(ctx);
  const response = await fetch(`${ctx.baseUrl}/api${path}`, {
    method: init.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(key ? { "X-Api-Key": key } : {}),
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await response.text();
  let body: { success?: boolean; data?: unknown; error?: string; details?: string } = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    // Not Prunerr's JSON: reported below with the status
  }
  if (response.status === 401 && !key) {
    // Prunerr wants a key and HexOS has none to give: an install from before the script set one
    ctx.fail("Prunerr asked HexOS to sign in. Update Prunerr from HexOS so it gets an API key HexOS knows, then try again.");
  }
  if (!response.ok || body.success === false) {
    const reason = [body.error, body.details].filter(Boolean).join(" ") || `${response.status} ${text.slice(0, 200)}`;
    throw new Error(reason);
  }
  return body.data as T;
}

async function waitForPrunerr(ctx: HookContext) {
  try {
    await ctx.waitForApp("/api/health", { maxAttempts: 24 });
  } catch {
    ctx.fail("Prunerr isn't answering yet. Try again once it has started.");
  }
  // /api/health answers anyone; this makes a refused sign-in fail here, in its own words
  await prunerr(ctx, "/settings");
}

const readSettings = (ctx: HookContext) => prunerr<PrunerrSettings>(ctx, "/settings");

/** Asks Prunerr to reach the app with these details, from Prunerr's own container. */
async function testFromPrunerr(ctx: HookContext, service: string, name: string, body: Record<string, string>) {
  try {
    await prunerr(ctx, `/settings/test/${service}`, { method: "POST", body });
  } catch (error) {
    ctx.fail(`Prunerr couldn't reach ${name}`, [
      { label: "Address", value: body.url },
      { label: "Reason", value: error instanceof Error ? error.message : String(error) },
    ]);
  }
}

async function save(ctx: HookContext, name: string, body: Record<string, unknown>) {
  try {
    await prunerr(ctx, "/settings", { method: "PUT", body });
  } catch (error) {
    ctx.fail(`Prunerr didn't save ${name}`, [{ label: "Reason", value: error instanceof Error ? error.message : String(error) }]);
  }
}

/**
 * With CONFIG_FROM_ENV the owner's environment variables own these settings, and Prunerr ignores a
 * save to them. Nothing HexOS writes would stick, so the link says so instead of looking done.
 */
function refuseEnvManaged(ctx: HookContext, settings: PrunerrSettings, keys: string[], name: string) {
  const locked = keys.filter((key) => settings.envManaged?.includes(key));
  if (locked.length === 0) return;
  const message = `Prunerr takes its ${name} settings from environment variables (CONFIG_FROM_ENV), so HexOS left them as they are.`;
  if (ctx.skip) ctx.skip(message, [{ label: "Locked settings", value: locked.join(", ") }]);
  ctx.fail(message, [{ label: "Locked settings", value: locked.join(", ") }]);
}

/**
 * Whether Prunerr has this key. It answers with dots in place of a saved key,
 * so then all there is to see is that there is one; it was just saved.
 */
function hasKey(saved: string | undefined, key: string): boolean {
  return saved === key || /^•+$/.test(saved ?? "");
}

// --- reading other apps ------------------------------------------------------------

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return undefined;
  }
}

/** An app's config folder among its mounts: the chart fixes /config, or its host path ends in it. */
function configMount(mounts: ContextMount[], appId: string): ContextMount | undefined {
  return (
    mounts.find((m) => m.containerPath === "/config" || m.containerPath === "/app/config") ??
    mounts.find((m) => new RegExp(`/${appId}(-\\d+)?/config$`).test(m.hostPath))
  );
}

/** Reads something an app writes at its first start, waiting up to about two minutes for it. */
async function readWhenWritten<T>(ctx: HookContext, read: () => Promise<T | undefined> | T | undefined): Promise<T | undefined> {
  for (let attempt = 0; attempt < 24; attempt++) {
    const value = await read();
    if (value) return value;
    await ctx.sleep(5_000);
  }
  return undefined;
}

async function appUrl(ctx: HookContext, appId: string, name: string): Promise<string> {
  const url = await ctx.getInstalledAppUrl(appId);
  if (!url) ctx.fail(`${name} isn't installed, or HexOS can't find its port`);
  return url.replace(/\/+$/, "");
}

/** The same app, whichever way Prunerr was given its address: host and port, ignoring the scheme and any path. */
function sameServer(a: string | undefined, b: string): boolean {
  if (!a) return false;
  try {
    const left = new URL(a);
    const right = new URL(b);
    return left.hostname === right.hostname && (left.port || "80") === (right.port || "80");
  } catch {
    return false;
  }
}

// --- Sonarr and Radarr --------------------------------------------------------------

async function connectArr(ctx: HookContext, arrId: ArrId) {
  const linked = ctx.linkedApp?.(arrId) ?? null;
  const copy = linked?.name ?? arrId;
  const name = linked?.displayName ?? NAMES[arrId];
  await ctx.registerCheckpoints([
    { id: "locate", message: `Finding ${name}` },
    { id: "test", message: `Checking Prunerr can reach ${name}` },
    { id: "save", message: `Adding ${name} to Prunerr` },
  ]);

  await waitForPrunerr(ctx);
  const url = await appUrl(ctx, arrId, name);
  const mounts = await ctx.getInstalledAppMounts(arrId);
  const config = configMount(mounts, arrId);
  if (!config) ctx.fail(`HexOS couldn't find ${name}'s settings folder`);
  const apiKey = await readWhenWritten(ctx, () => readText(`${config.localPath}/config.xml`)?.match(/<ApiKey>([^<]+)<\/ApiKey>/)?.[1]);
  if (!apiKey) ctx.fail(`HexOS couldn't read ${name}'s API key yet. Try again once it has started.`);
  await ctx.emitCheckpoint("locate");

  await testFromPrunerr(ctx, arrId, name, { url, apiKey });
  await ctx.emitCheckpoint("test");

  const settings = await readSettings(ctx);
  const primary = settings.services?.[arrId] ?? {};
  const instances = [...(settings.arrInstances?.[arrId] ?? [])];
  const isThis = (entry: { url?: string; apiKey?: string }) => entry.apiKey === apiKey || sameServer(entry.url, url);
  const base = copy.startsWith(`${arrId}-`) ? copy : `${arrId}-hexos`;
  // The one an earlier run added, too: its address may have changed since
  const known = instances.findIndex((entry) => isThis(entry) || entry.id === base);
  let note: string;

  if (known >= 0) {
    // Prunerr already has it as an extra instance: put its address and key back, keep the rest
    instances[known] = { ...instances[known], url, apiKey };
    refuseEnvManaged(ctx, settings, [`${arrId}_instances`], name);
    await save(ctx, name, { arrInstances: { [arrId]: instances } });
    note = `Prunerr already had ${name} as "${instances[known].name}". Its address and key are up to date.`;
  } else if (!primary.url || !primary.apiKey || isThis(primary)) {
    // The main slot is empty, or already this app
    refuseEnvManaged(ctx, settings, [`${arrId}_url`, `${arrId}_apiKey`], name);
    await save(ctx, name, { services: { [arrId]: { url, apiKey } } });
    note = `Prunerr uses ${name} at ${url}.`;
  } else {
    // The owner set up another one by hand: this one joins beside it
    const taken = new Set(instances.map((entry) => entry.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    instances.push({ id, name, url, apiKey });
    refuseEnvManaged(ctx, settings, [`${arrId}_instances`], name);
    await save(ctx, name, { arrInstances: { [arrId]: instances } });
    note = `Prunerr already used another ${NAMES[arrId]} at ${primary.url}, so ${name} was added beside it.`;
  }

  // What Prunerr holds now, read back from Prunerr
  const after = await readSettings(ctx);
  const saved = [after.services?.[arrId] ?? {}, ...(after.arrInstances?.[arrId] ?? [])].some(
    (entry) => hasKey(entry.apiKey, apiKey) && sameServer(entry.url, url),
  );
  if (!saved) ctx.fail(`Prunerr saved ${name}, but HexOS couldn't find it there. Run this again.`);
  await ctx.emitCheckpoint("save", note);
}

// --- media servers ----------------------------------------------------------------------

/**
 * Prunerr reads one media server. Whether it may use this one: yes when it has none yet or already
 * uses this kind, otherwise only when the owner says to switch.
 */
async function maySwitch(ctx: HookContext, settings: PrunerrSettings, serverId: MediaServerId): Promise<boolean> {
  const current = settings.mediaServerType ?? "plex";
  const slot = settings.services?.[current === "plex" ? "plex" : "jellyfin"] ?? {};
  const configured = current === "plex" ? Boolean(slot.url && slot.token) : Boolean(slot.url && slot.apiKey);
  if (!configured || current === serverId) return true;
  const answers = await ask(
    ctx,
    [
      {
        type: "question",
        id: "switch",
        question: {
          question: `Switch Prunerr to ${NAMES[serverId]}`,
          description: "Prunerr reads one media server at a time. Your rules and history stay.",
          type: "boolean",
          key: "switch",
          required: true,
        },
      },
    ],
    { title: `Switch Prunerr to ${NAMES[serverId]}`, description: `Prunerr uses ${NAMES[current]} at ${slot.url} now.` },
  );
  return answers?.switch === true;
}

async function useMediaServer(ctx: HookContext, serverId: MediaServerId, url: string, credential: string) {
  const name = NAMES[serverId];
  const service = serverId === "plex" ? "plex" : "jellyfin";
  const field = serverId === "plex" ? "token" : "apiKey";

  await testFromPrunerr(ctx, serverId, name, { url, [field]: credential });
  await ctx.emitCheckpoint("test");

  const settings = await readSettings(ctx);
  refuseEnvManaged(ctx, settings, [`${service}_url`, `${service}_${field}`], name);
  if (!(await maySwitch(ctx, settings, serverId))) {
    const message = `Prunerr still uses ${NAMES[settings.mediaServerType ?? "plex"]}. Run Connect to ${name} again to switch.`;
    if (ctx.skip) ctx.skip(message);
    ctx.fail(message);
  }
  await save(ctx, name, { mediaServerType: serverId, services: { [service]: { url, [field]: credential } } });

  const after = await readSettings(ctx);
  const slot = after.services?.[service] ?? {};
  if (after.mediaServerType !== serverId || !hasKey(slot[field], credential) || !sameServer(slot.url, url)) {
    ctx.fail(`Prunerr saved ${name}, but HexOS couldn't find it there. Run this again.`);
  }
  await ctx.emitCheckpoint("save", `Prunerr reads ${name} at ${url}. Pick the libraries it watches in Prunerr's Settings.`);
}

async function connectPlex(ctx: HookContext) {
  await ctx.registerCheckpoints([
    { id: "locate", message: "Finding Plex" },
    { id: "test", message: "Checking Prunerr can reach Plex" },
    { id: "save", message: "Adding Plex to Prunerr" },
  ]);
  await waitForPrunerr(ctx);
  const url = await appUrl(ctx, "plex", "Plex");
  const mounts = await ctx.getInstalledAppMounts("plex");
  const config = mounts.find((m) => m.containerPath === "/config") ?? mounts.find((m) => m.hostPath.endsWith("/plex/config"));
  if (!config) ctx.fail("HexOS couldn't find Plex's settings folder");
  const prefs = `${config.localPath}/Library/Application Support/Plex Media Server/Preferences.xml`;
  // Plex has a token once it is claimed, which its own setup does with the owner's Plex sign-in
  const token = await readWhenWritten(ctx, () => readText(prefs)?.match(/PlexOnlineToken="([^"]+)"/)?.[1]);
  if (!token) {
    const message = "Plex isn't signed in to a Plex account yet. Run Pre-configure Plex, then connect Prunerr again.";
    if (ctx.skip) ctx.skip(message);
    ctx.fail(message);
  }
  await ctx.emitCheckpoint("locate");
  await useMediaServer(ctx, "plex", url, token);
}

interface SignIn {
  username: string;
  password: string;
}

async function ask(ctx: HookContext, inputs: HookInputDeclaration[], prompt: { title: string; description: string }) {
  if (typeof ctx.askForInputs !== "function") return undefined;
  return ctx.askForInputs(inputs, prompt).catch((error: unknown) => {
    if (error instanceof Error && error.name === "HookInputsUnanswered") return undefined;
    throw error;
  });
}

/** Jellyfin and Emby: the same API, Emby's under /emby and with its own client header. */
function jellyfinLike(serverId: "jellyfin" | "emby", base: string) {
  const emby = serverId === "emby";
  const api = emby ? `${base}/emby` : base;
  const client = `${emby ? "Emby" : "MediaBrowser"} Client="HexOS", Device="Setup", DeviceId="hexos-prunerr-link", Version="1.0.0"`;
  // Jellyfin 10.11+ refuses X-Emby-* headers; Emby only knows them
  const clientHeader = emby ? "X-Emby-Authorization" : "Authorization";
  const tokenHeaders = (token: string): Record<string, string> =>
    emby ? { "X-Emby-Token": token } : { Authorization: `${client}, Token="${token}"` };

  /** A session token for the account, undefined when the server refuses it. Fails when it doesn't answer. */
  const signIn = async (ctx: HookContext, account: SignIn): Promise<string | undefined> => {
    const response = await fetch(`${api}/Users/AuthenticateByName`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [clientHeader]: client },
      body: JSON.stringify({ Username: account.username, Pw: account.password }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined);
    if (!response) ctx.fail(`${NAMES[serverId]} didn't answer. Try again once it's running.`);
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      return undefined;
    }
    if (!response.ok) ctx.fail(`${NAMES[serverId]} didn't answer its sign-in (${response.status}). Try again once it's running.`);
    const body = (await response.json()) as { AccessToken?: string; User?: { Policy?: { IsAdministrator?: boolean } } };
    if (body.User?.Policy?.IsAdministrator === false) {
      ctx.fail(`That account isn't an administrator in ${NAMES[serverId]}. Prunerr needs an administrator's sign-in to make its API key.`);
    }
    return body.AccessToken;
  };

  /** The key named Prunerr, made with the administrator's session when there is none yet. */
  const apiKey = async (ctx: HookContext, token: string): Promise<string> => {
    const headers = tokenHeaders(token);
    const find = async () => {
      const response = await fetch(`${api}/Auth/Keys`, { headers, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) ctx.fail(`${NAMES[serverId]} didn't list its API keys`, [{ label: "Status", value: String(response.status) }]);
      const keys = ((await response.json()) as { Items?: Array<{ AppName?: string; AccessToken?: string; DateCreated?: string }> }).Items ?? [];
      return keys
        .filter((key) => key.AppName === KEY_APP_NAME && key.AccessToken)
        .sort((a, b) => (b.DateCreated ?? "").localeCompare(a.DateCreated ?? ""))[0]?.AccessToken;
    };
    const existing = await find();
    if (existing) return existing;
    const created = await fetch(`${api}/Auth/Keys?App=${KEY_APP_NAME}`, { method: "POST", headers, signal: AbortSignal.timeout(15_000) });
    if (!created.ok) ctx.fail(`${NAMES[serverId]} didn't make an API key for Prunerr`, [{ label: "Status", value: String(created.status) }]);
    const made = await find();
    if (!made) ctx.fail(`${NAMES[serverId]} didn't make an API key for Prunerr`);
    return made;
  };

  return { signIn, apiKey };
}

/**
 * A session with the owner's Jellyfin or Emby administrator: the account they gave for a server they
 * already had, else the sign-in they chose for this install, else the one they type now.
 */
async function adminSession(ctx: HookContext, serverId: "jellyfin" | "emby", server: ReturnType<typeof jellyfinLike>): Promise<string> {
  const name = NAMES[serverId];
  const runsAs = ctx.linkedApp?.(serverId)?.name ?? serverId;
  if (ctx.keptApps?.includes(runsAs) && ctx.tryExistingSignIn) {
    const token = await ctx.tryExistingSignIn(runsAs, (account) => server.signIn(ctx, account), {
      title: `Sign in to ${name}`,
      description: `${name} refused the admin account you gave. Enter an administrator's username and password so Prunerr can get an API key.`,
      username: true,
      app: name,
    });
    if (token === "refused") {
      const message = `${name} refused the admin account you gave, so HexOS couldn't connect Prunerr to it.`;
      if (ctx.skip) ctx.skip(message);
      ctx.fail(message);
    }
    if (token) return token;
  } else if (ctx.signIn) {
    const token = await server.signIn(ctx, ctx.signIn);
    if (token) return token;
  }
  const answers = await ask(
    ctx,
    [
      { type: "question", id: "username", question: { question: `${name} username`, type: "text", key: "username", required: true } },
      { type: "question", id: "password", question: { question: `${name} password`, type: "password", key: "password", required: true } },
    ],
    {
      title: `Sign in to ${name}`,
      description: `Enter an administrator's sign-in for ${name}. HexOS uses it once to make an API key for Prunerr, and doesn't keep it.`,
    },
  );
  const username = typeof answers?.username === "string" ? answers.username.trim() : "";
  const password = typeof answers?.password === "string" ? answers.password : "";
  if (!username || !password) {
    const message = `Prunerr needs an administrator's sign-in for ${name} to make its API key. Run Connect to ${name} from Prunerr to give it.`;
    if (ctx.skip) ctx.skip(message);
    ctx.fail(message);
  }
  const token = await server.signIn(ctx, { username, password });
  if (!token) ctx.fail(`${name} refused that sign-in. Run Connect to ${name} again with an administrator's account.`);
  return token;
}

async function connectJellyfinLike(ctx: HookContext, serverId: "jellyfin" | "emby") {
  const name = NAMES[serverId];
  await ctx.registerCheckpoints([
    { id: "locate", message: `Getting an API key from ${name}` },
    { id: "test", message: `Checking Prunerr can reach ${name}` },
    { id: "save", message: `Adding ${name} to Prunerr` },
  ]);
  await waitForPrunerr(ctx);
  const url = await appUrl(ctx, serverId, name);
  const server = jellyfinLike(serverId, url);
  const token = await adminSession(ctx, serverId, server);
  const apiKey = await server.apiKey(ctx, token);
  await ctx.emitCheckpoint("locate");
  await useMediaServer(ctx, serverId, url, apiKey);
}

// --- Seerr and Tautulli -----------------------------------------------------------------

async function connectSeerr(ctx: HookContext) {
  await ctx.registerCheckpoints([
    { id: "locate", message: "Finding Seerr" },
    { id: "test", message: "Checking Prunerr can reach Seerr" },
    { id: "save", message: "Adding Seerr to Prunerr" },
  ]);
  await waitForPrunerr(ctx);
  const url = await appUrl(ctx, "seerr", "Seerr");
  const config = configMount(await ctx.getInstalledAppMounts("seerr"), "seerr");
  if (!config) ctx.fail("HexOS couldn't find Seerr's settings folder");
  const apiKey = await readWhenWritten(ctx, () => {
    try {
      return (JSON.parse(readText(`${config.localPath}/settings.json`) ?? "") as { main?: { apiKey?: string } }).main?.apiKey;
    } catch {
      return undefined;
    }
  });
  if (!apiKey) ctx.fail("HexOS couldn't read Seerr's API key yet. Try again once it has started.");
  await ctx.emitCheckpoint("locate");

  // Prunerr talks to Seerr through its Overseerr settings: Seerr kept Overseerr's API
  await testFromPrunerr(ctx, "overseerr", "Seerr", { url, apiKey });
  await ctx.emitCheckpoint("test");
  const settings = await readSettings(ctx);
  refuseEnvManaged(ctx, settings, ["overseerr_url", "overseerr_apiKey"], "Seerr");
  await save(ctx, "Seerr", { services: { overseerr: { url, apiKey } } });
  const slot = (await readSettings(ctx)).services?.overseerr ?? {};
  if (!hasKey(slot.apiKey, apiKey) || !sameServer(slot.url, url)) ctx.fail("Prunerr saved Seerr, but HexOS couldn't find it there. Run this again.");
  await ctx.emitCheckpoint("save", `Prunerr reads requests from Seerr at ${url}.`);
}

async function connectTautulli(ctx: HookContext) {
  await ctx.registerCheckpoints([
    { id: "locate", message: "Finding Tautulli" },
    { id: "test", message: "Checking Prunerr can reach Tautulli" },
    { id: "save", message: "Adding Tautulli to Prunerr" },
  ]);
  await waitForPrunerr(ctx);
  const url = await appUrl(ctx, "tautulli", "Tautulli");
  const config = configMount(await ctx.getInstalledAppMounts("tautulli"), "tautulli");
  if (!config) ctx.fail("HexOS couldn't find Tautulli's settings folder");
  // Tautulli writes config.ini, with its API key, at its first start
  const apiKey = await readWhenWritten(ctx, () => {
    const line = readText(`${config.localPath}/config.ini`)
      ?.split("\n")
      .find((each) => /^api_key\s*=/.test(each));
    return line?.replace(/^api_key\s*=\s*/, "").trim().replace(/^"(.*)"$/, "$1") || undefined;
  });
  if (!apiKey) ctx.fail("HexOS couldn't read Tautulli's API key yet. Try again once it has started.");
  await ctx.emitCheckpoint("locate");

  await testFromPrunerr(ctx, "tautulli", "Tautulli", { url, apiKey });
  await ctx.emitCheckpoint("test");
  const settings = await readSettings(ctx);
  refuseEnvManaged(ctx, settings, ["tautulli_url", "tautulli_apiKey"], "Tautulli");
  await save(ctx, "Tautulli", { services: { tautulli: { url, apiKey } } });
  const slot = (await readSettings(ctx)).services?.tautulli ?? {};
  if (!hasKey(slot.apiKey, apiKey) || !sameServer(slot.url, url)) ctx.fail("Prunerr saved Tautulli, but HexOS couldn't find it there. Run this again.");
  await ctx.emitCheckpoint("save", `Prunerr reads watch history from Tautulli at ${url}.`);
}

export const sonarr = (ctx: HookContext) => connectArr(ctx, "sonarr");
export const radarr = (ctx: HookContext) => connectArr(ctx, "radarr");
export const plex = (ctx: HookContext) => connectPlex(ctx);
export const jellyfin = (ctx: HookContext) => connectJellyfinLike(ctx, "jellyfin");
export const emby = (ctx: HookContext) => connectJellyfinLike(ctx, "emby");
export const seerr = (ctx: HookContext) => connectSeerr(ctx);
export const tautulli = (ctx: HookContext) => connectTautulli(ctx);
