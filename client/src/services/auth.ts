export interface AuthStatus {
  authDisabled: boolean;
  setupRequired: boolean;
  setupCodeRequired: boolean;
  authenticated: boolean;
  passwordFromEnv: boolean;
}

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
};

export const AUTH_STATUS_KEY = ['auth-status'] as const;
export const MIN_PASSWORD_LENGTH = 8;

/** Fired when any API call finds the session has ended. */
export const SIGNED_OUT_EVENT = 'prunerr:signed-out';
