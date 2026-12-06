import type { Session } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { supabase } from './supabase';
import { reportAuthError } from './auth';

const REQUEST_TIMEOUT_MS = 20_000;
const SERVER_WAKE_MESSAGE = 'Server is waking up, retry in ~30s';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const baseUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new ApiError('Set EXPO_PUBLIC_API_URL in mobile/.env.');
  }
  if (!__DEV__ && !baseUrl.startsWith('https://')) {
    throw new ApiError('Set EXPO_PUBLIC_API_URL to an HTTPS backend URL for production.');
  }
  if (
    __DEV__ &&
    Platform.OS === 'android' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/i.test(baseUrl)
  ) {
    throw new ApiError(
      'On Android, localhost points to the device. Set EXPO_PUBLIC_API_URL to your computer’s LAN address or your HTTPS backend URL.',
    );
  }
  if (!supabase) {
    throw new ApiError('Supabase is not configured. Check your mobile/.env.');
  }

  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    throw new ApiError(`Could not read your session: ${sessionError.message}`);
  }

  let response = await sendRequest(
    baseUrl,
    path,
    init,
    data.session?.access_token ?? null,
  );

  if (response.status === 401 && data.session) {
    let refreshedSession: Session;
    try {
      const { data: refreshedData, error: refreshError } =
        await supabase.auth.refreshSession();
      if (refreshError || !refreshedData.session) {
        const message =
          'Your session could not be refreshed. Please sign in again.';
        reportAuthError(message);
        throw new ApiError(message, 401);
      }
      refreshedSession = refreshedData.session;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      const message =
        'Your session could not be refreshed. Please sign in again.';
      reportAuthError(message);
      throw new ApiError(message, 401);
    }

    response = await sendRequest(
      baseUrl,
      path,
      init,
      refreshedSession.access_token,
    );
    if (response.status === 401) {
      const expiredMessage =
        'Your session was rejected after refreshing. Please sign in again.';
      reportAuthError(expiredMessage);
      let signOutError = '';
      try {
        const { error } = await supabase.auth.signOut();
        if (error) {
          signOutError = error.message;
        }
      } catch (error) {
        signOutError =
          error instanceof Error ? error.message : 'Unable to clear the session.';
      }
      const message = signOutError
        ? `${expiredMessage} ${signOutError}`
        : expiredMessage;
      if (message !== expiredMessage) {
        reportAuthError(message);
      }
      throw new ApiError(message, 401);
    }
  }

  const responseText = await response.text();
  const body = parseResponse(responseText);
  if (!response.ok) {
    throw new ApiError(readErrorMessage(body, response.status), response.status);
  }
  if (!responseText) {
    return undefined as T;
  }
  if (body === undefined) {
    throw new ApiError('The server returned an unreadable response.', response.status);
  }
  return body as T;
}

async function sendRequest(
  baseUrl: string,
  path: string,
  init: RequestInit,
  accessToken: string | null,
): Promise<Response> {
  const headers = new Headers(init.headers);
  let timedOut = false;
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort();
  if (init.signal?.aborted) {
    controller.abort();
  } else {
    init.signal?.addEventListener('abort', abortFromCaller, { once: true });
  }

  headers.set('Accept', 'application/json');
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  } else {
    headers.delete('Authorization');
  }

  try {
    return await fetch(`${baseUrl}/${path.replace(/^\/+/, '')}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new ApiError(SERVER_WAKE_MESSAGE, 408);
    }
    if (init.signal?.aborted) {
      throw new ApiError('Request was cancelled.');
    }
    throw new ApiError('Unable to reach the server. Check your connection and server URL.');
  } finally {
    clearTimeout(timeout);
    init.signal?.removeEventListener('abort', abortFromCaller);
  }
}

function parseResponse(responseText: string): unknown {
  if (!responseText) {
    return undefined;
  }
  try {
    return JSON.parse(responseText) as unknown;
  } catch {
    return undefined;
  }
}

function readErrorMessage(body: unknown, status: number): string {
  if (typeof body === 'string') {
    return body;
  }
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (typeof record.detail === 'string') {
      return record.detail;
    }
    if (typeof record.message === 'string') {
      return record.message;
    }
    if (Array.isArray(record.detail)) {
      const messages = record.detail.flatMap((item: unknown) => {
        if (
          item &&
          typeof item === 'object' &&
          'msg' in item &&
          typeof item.msg === 'string'
        ) {
          return [item.msg];
        }
        return [];
      });
      if (messages.length) {
        return messages.join(' ');
      }
    }
  }
  return `Request failed (${status}). Please try again.`;
}
