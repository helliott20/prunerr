export interface AuthStatus {
  authDisabled: boolean;
  setupRequired: boolean;
  authenticated: boolean;
  /** The rest is only sent to someone who is already in. */
  passwordSet?: boolean;
  passwordFromEnv?: boolean;
  /** Let in without the password because of the network this browser is on. */
  localAccess?: boolean;
  access?: { mode: 'local' | 'always'; networks: string[] };
  defaultNetworks?: string[];
  /** Which parts of `access` the container's environment decides. */
  accessFromEnv?: { mode: boolean; networks: boolean };
  /** Nobody has chosen who needs the password yet. */
  choiceNeeded?: boolean;
  /** The install is run from environment variables. */
  usesEnv?: boolean;
  /** Variables to add so that the environment matches the saved choice. */
  envNeeded?: string[];
  clientAddress?: string;
}

export type SignedInStatus = Required<AuthStatus>;

/** Carries the server's error code, so the UI can show a translated message. */
export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/auth/${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AuthError('UNREACHABLE', 'Prunerr is not responding');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new AuthError(result?.code ?? 'UNKNOWN', result?.error ?? `HTTP ${response.status}`);
  }
  return result.data as T;
}

export const authApi = {
  status: () => request<AuthStatus>('GET', 'status'),
  setup: (password: string, code?: string) => request<void>('POST', 'setup', { password, code }),
  login: (password: string) => request<void>('POST', 'login', { password }),
  logout: () => request<void>('POST', 'logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('PUT', 'password', { currentPassword, newPassword }),
  setAccess: (access: SignedInStatus['access']) => request<void>('PUT', 'access', access),
};

export const AUTH_STATUS_KEY = ['auth-status'] as const;
export const MIN_PASSWORD_LENGTH = 8;

/** Fired when any API call finds the session has ended. */
export const SIGNED_OUT_EVENT = 'prunerr:signed-out';
