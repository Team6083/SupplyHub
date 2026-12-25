import { createApiClient, sendJson, type ApiClient, type SharedAuth } from '../client';
import { recordBuild } from '../builds';
import { setProcurementHubClient } from './mutator';

/**
 * The procurement-hub client: its own base URL (config.apis.procurementHub) over the shared token and renewal. The
 * backend is optional: when it refuses even a renewed token (the audience is missing, for one), no new sign-in is
 * started and only the request fails.
 */
export function createProcurementHubClient(baseUrl: string, auth: SharedAuth & { fetchImpl?: typeof fetch }) {
  const client = createApiClient({ ...auth, signInOnRefusedToken: false, baseUrl, onResponse: (res) => recordBuild('procurementHub', res) });
  setProcurementHubClient(client);
  return client;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * Typed JSON requests by path (after /api/v1), for the hand-written calls of this backend; the generated functions go
 * through the same client.
 */
export function requests(client: ApiClient) {
  const request = <T>(method: string, path: string, o: RequestOptions & { body?: unknown } = {}): Promise<T> => {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(o.query ?? {})) {
      if (v !== undefined) query.set(k, String(v));
    }
    const qs = query.size > 0 ? `?${query}` : '';
    return sendJson<T>(client, path + qs, {
      method,
      headers: { ...(o.body !== undefined && { 'Content-Type': 'application/json' }), ...o.headers },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: o.signal,
    });
  };
  return {
    get: <T>(path: string, o?: RequestOptions) => request<T>('GET', path, o),
    post: <T>(path: string, body?: unknown, o?: RequestOptions) => request<T>('POST', path, { ...o, body }),
    put: <T>(path: string, body?: unknown, o?: RequestOptions) => request<T>('PUT', path, { ...o, body }),
    patch: <T>(path: string, body?: unknown, o?: RequestOptions) => request<T>('PATCH', path, { ...o, body }),
    delete: <T>(path: string, o?: RequestOptions) => request<T>('DELETE', path, o),
  };
}

export type Requests = ReturnType<typeof requests>;
