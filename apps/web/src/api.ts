export type Settings = { timeZone: string; theme: 'SYSTEM' | 'LIGHT' | 'DARK' };
export type User = { id: string; name: string; email: string; settings: Settings };

const messages: Record<string, string> = {
  INVALID_INPUT: 'Check the information you entered.',
  INVALID_CREDENTIALS: 'Enter a valid email address and password.',
  CONFLICT: 'That record already exists.',
  EMAIL_EXISTS: 'An account with that email already exists.',
  NOT_FOUND: 'That record is unavailable.',
  INVALID_EVENT_SCHEDULE: 'Check the event start, end and repeat dates. Series can repeat for up to two years.',
  CALENDAR_RANGE_TOO_DENSE: 'This period has too many events to display at once. Choose a smaller view.',
  CHANNEL_UNAVAILABLE: 'This delivery channel is unavailable.',
  AUTH_REQUIRED: 'Sign in to continue.',
  RATE_LIMITED: 'Too many requests. Try again in a few minutes.',
};

class ApiError extends Error {
  constructor(public status: number, code: string) {
    super(messages[code] ?? 'LifeOS couldn’t complete that request. Try again.');
  }
}

let refreshing: Promise<void> | undefined;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    ...init,
    headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json();
  if (!response.ok) throw new ApiError(response.status, result.code);
  return result as T;
}

export async function authenticated<T>(path: string, init?: RequestInit) {
  try {
    return await request<T>(path, init);
  } catch (error) {
    if (!isUnauthorized(error)) throw error;
    refreshing ??= refreshSession().finally(() => {
      refreshing = undefined;
    });
    await refreshing;
    return request<T>(path, init);
  }
}

async function refreshSession() {
  const refresh = () => request<void>('/auth/refresh', { method: 'POST' });
  if (!navigator.locks) return refresh();
  return navigator.locks.request('lifeos-session-refresh', async () => {
    try {
      await request<User>('/auth/me');
    } catch (error) {
      if (!isUnauthorized(error)) throw error;
      await refresh();
    }
  });
}

export function isUnauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Couldn’t reach LifeOS. Check your connection and try again.';
}

export const api = {
  me: () => authenticated<User>('/auth/me'),
  signIn: (data: { email: string; password: string; name?: string }, register: boolean) => request<User>(
    register ? '/auth/register' : '/auth/login', { method: 'POST', body: JSON.stringify(data) },
  ).catch((error) => {
    if (register && error instanceof ApiError && error.status === 409) {
      throw new ApiError(409, 'EMAIL_EXISTS');
    }
    throw error;
  }),
  signOut: () => request<void>('/auth/logout', { method: 'POST' }),
  saveSettings: (settings: Settings) => authenticated<Settings>(
    '/settings', { method: 'PATCH', body: JSON.stringify(settings) },
  ),
};
