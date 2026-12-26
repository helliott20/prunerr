/**
 * What the server sends in place of a saved key, token or webhook link. Saving
 * it back keeps what is saved. Matches SECRET_MASK in settingSecrets.ts.
 */
export const SECRET_MASK = '••••••••';

export function isMasked(value: string | undefined): boolean {
  return Boolean(value?.includes(SECRET_MASK));
}

/** Whether a saved key may be used with this address: same server, any path. */
export function isSameServer(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
