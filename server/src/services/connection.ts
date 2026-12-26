import settingsRepo from '../db/repositories/settings';

/** Whether two addresses are the same server. The path may differ. */
export function isSameServer(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  try {
    const [left, right] = [new URL(a), new URL(b)];
    // Addresses that aren't http(s) all have the origin "null".
    return left.origin !== 'null' && left.origin === right.origin;
  } catch {
    return false;
  }
}

/**
 * The address and credential to use for a service: what is saved, then the
 * environment. The environment's credential isn't used with another address.
 */
export function resolveConnection(
  service: string,
  field: 'apiKey' | 'token',
  env: { url?: string; credential?: string }
): { url: string; credential: string } {
  const url = settingsRepo.getValue(`${service}_url`) || env.url || '';
  const saved = settingsRepo.getValue(`${service}_${field}`);
  return { url, credential: saved || (isSameServer(url, env.url) ? env.credential : '') || '' };
}
