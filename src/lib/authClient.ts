/**
 * Browser side of the server auth. The token is issued by /api/auth/* and is
 * checked on the server for every protected /api route.
 */
const TOKEN_KEY = 'love_app_session_token';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

/** Same as fetch, but adds the session token. A 401 with a stored token means the session ended. */
export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 && token && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('auth:expired'));
  }
  return res;
}

export interface LoginResponse {
  success: boolean;
  error?: string;
  token?: string;
  username?: string;
  role?: 'admin' | 'user';
  id?: string;
  /** Firestore document id of this account, for reading only your own document. */
  accountDocId?: string;
  firebaseToken?: string;
  requires2FA?: boolean;
  challenge?: string;
  defaultPassword?: boolean;
  /** HTTP status of the response (added client side) */
  status?: number;
}

async function postJson(url: string, body: unknown): Promise<LoginResponse> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (json && typeof json === 'object') return { ...(json as LoginResponse), status: res.status };
    return { success: false, error: `Server error (${res.status})`, status: res.status };
  } catch {
    return { success: false, error: 'Could not reach the server.', status: 0 };
  }
}

export const apiLogin = (username: string, password: string) =>
  postJson('/api/auth/login', { username, password });

export const apiVerify2FA = (challenge: string, code: string, kind: 'totp' | 'backup') =>
  postJson('/api/auth/verify-2fa', { challenge, code, kind });

/** Validates the stored token and returns a fresh one. Pass newUsername after a rename. */
export async function apiSession(newUsername?: string): Promise<LoginResponse> {
  const token = getAuthToken();
  if (!token) return { success: false, error: 'No session' };
  try {
    const res = await fetch('/api/auth/session', {
      method: newUsername ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(newUsername ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(newUsername ? { body: JSON.stringify({ username: newUsername }) } : {}),
    });
    const json = await res.json().catch(() => null);
    if (json && typeof json === 'object') return { ...(json as LoginResponse), ...(res.ok ? {} : { success: false }) };
    return { success: false, error: `Server error (${res.status})` };
  } catch {
    return { success: false, error: 'Could not reach the server.' };
  }
}

/** Public. Files a "I forgot my password" request the gym owner resolves from the panel. */
export const apiRequestPasswordReset = (username: string) =>
  postJson('/api/auth/password-reset-request', { username });

/** Signed-in password change. The server verifies the current password and hashes the new one. */
export async function apiChangePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const res = await authFetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const json = await res.json().catch(() => null);
    if (json && typeof json === 'object') {
      return res.ok ? (json as any) : { success: false, error: (json as any).error || 'Could not change the password.' };
    }
    return { success: false, error: `Server error (${res.status})` };
  } catch {
    return { success: false, error: 'Could not reach the server.' };
  }
}
