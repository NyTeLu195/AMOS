import { tokenManager } from '@/lib/auth/tokenManager';
import { apiBase, newId, RequestHeaders } from './config';
import { ApiError } from './errors';

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, QueryValue>;
  headers?: Record<string, string>;
  /** Attach the bearer token and handle 401 → refresh → retry once. Default true. */
  auth?: boolean;
  signal?: AbortSignal;
  /** Sent as Idempotency-Key for commands that must not be applied twice. */
  idempotencyKey?: string;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = `${apiBase}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    params.append(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  if (!text) return undefined;
  const type = response.headers.get('Content-Type') ?? '';
  if (type.includes('json')) {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }
  return text;
}

async function send(path: string, options: RequestOptions, accessToken: string | null): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    [RequestHeaders.correlationId]: newId(),
    ...options.headers,
  };
  const isForm = options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (options.idempotencyKey) headers[RequestHeaders.idempotencyKey] = options.idempotencyKey;
  try {
    return await fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
      signal: options.signal,
      cache: 'no-store',
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw ApiError.network();
  }
}

/** Sends the request with auth handling (401 → single-flight refresh → retry once). */
async function sendWithAuth(path: string, options: RequestOptions): Promise<Response> {
  const useAuth = options.auth !== false;
  let token = useAuth ? await tokenManager.getAccessToken() : null;
  let response = await send(path, options, token);

  if (response.status === 401 && useAuth && tokenManager.hasSession) {
    // Another request may already have rotated the token while this one was in flight.
    if (tokenManager.currentAccessToken && tokenManager.currentAccessToken !== token) {
      token = tokenManager.currentAccessToken;
    } else {
      const outcome = await tokenManager.refresh();
      if (outcome === 'unavailable') throw ApiError.network();
      token = outcome === 'ok' ? tokenManager.currentAccessToken : null;
    }
    if (token) response = await send(path, options, token);
  }
  return response;
}

/** Typed fetch wrapper. Throws {@link ApiError} for every non-2xx response. */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await sendWithAuth(path, options);
  const body = await parseBody(response);
  if (!response.ok) {
    throw ApiError.fromResponse(response.status, body, response.headers.get(RequestHeaders.correlationId));
  }
  return body as T;
}

/** Downloads a protected file (evidence, screenshots) as a Blob with the bearer token. */
export async function apiBlob(path: string, query?: Record<string, QueryValue>): Promise<Blob> {
  const response = await sendWithAuth(path, { method: 'GET', query, headers: { Accept: '*/*' } });
  if (!response.ok) {
    throw ApiError.fromResponse(response.status, await parseBody(response), response.headers.get(RequestHeaders.correlationId));
  }
  return response.blob();
}

export const api = {
  get: <T>(path: string, query?: Record<string, QueryValue>, options?: Omit<RequestOptions, 'method' | 'query'>) =>
    apiRequest<T>(path, { ...options, method: 'GET', query }),
  post: <T = void>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body: body ?? {} }),
  put: <T = void>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body: body ?? {} }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, 'method'>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
  /** multipart/form-data upload. `fields` are appended as extra form fields (e.g. reason). */
  upload: <T>(path: string, file: File | Blob, fields?: Record<string, string>, fileField = 'file', method: 'POST' | 'PUT' = 'POST') => {
    const form = new FormData();
    form.append(fileField, file);
    for (const [k, v] of Object.entries(fields ?? {})) form.append(k, v);
    return apiRequest<T>(path, { method, body: form });
  },
  blob: apiBlob,
};
