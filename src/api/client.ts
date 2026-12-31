import { readApiError } from '@team6083/ui';

/**
 * How a token renewal ended: a new token; refused by the identity provider, or impossible (only a new sign-in helps);
 * or the identity provider could not be reached, which may pass.
 */
export type RenewResult = { status: 'renewed'; token: string } | { status: 'refused' } | { status: 'unreachable' };

/** What every backend client shares: the token and its 401 renewal (one sign-in session, one access token). */
export interface SharedAuth {
  /** Returns the current access token, or undefined when unauthenticated. */
  getToken: () => Promise<string | undefined> | string | undefined;
  /** Attempts one token renewal; never rejects. */
  renew: () => Promise<RenewResult>;
  /** Called after a 401 whose renewal was 'unreachable' (starts retrying; no sign-in). */
  onRenewUnreachable?: () => void;
  /** Called when authentication cannot be recovered (starts signinRedirect). */
  onAuthFailure: () => void | Promise<void>;
}

export interface ApiClientOptions extends SharedAuth {
  /** Origin of the backend, e.g. https://partbook.example.org (no /api/v1 suffix). */
  baseUrl: string;
  /**
   * Whether a 401 for a freshly renewed token starts a new sign-in (the default). An optional backend says false:
   * the request only fails, and the rest of the app keeps working. A refused renewal always starts one.
   */
  signInOnRefusedToken?: boolean;
  /** The fetch to use; defaults to the global one. */
  fetchImpl?: typeof fetch;
  /** Called with every response that came back (any status), e.g. to read the backend's build headers. */
  onResponse?: (res: Response) => void;
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** A request as plain values, so it can be sent again after a token renewal. */
interface Outgoing {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  signal: AbortSignal | undefined;
}

function flatten(url: string, init: RequestInit = {}): Outgoing {
  return {
    url,
    method: init.method ?? 'GET',
    headers: { ...(init.headers as Record<string, string> | undefined) },
    body: init.body == null ? undefined : String(init.body),
    signal: init.signal ?? undefined,
  };
}

/** A client for one backend. Every backend gets its own (its own base URL) over the same token and renewal. */
export function createApiClient(opts: ApiClientOptions) {
  const doFetch = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  function send(o: Outgoing, token: string | undefined) {
    const headers = { ...o.headers };
    if (token) headers.Authorization = `Bearer ${token}`;
    return doFetch(o.url, { method: o.method, headers, body: o.body, signal: o.signal }).then((res) => {
      opts.onResponse?.(res);
      return res;
    });
  }

  /**
   * The app's fetch: adds the bearer token, renews once on 401 (then starts a new sign-in, see
   * `signInOnRefusedToken`; never when the renewal was 'unreachable') and throws ApiError for every non-2xx answer,
   * so callers only ever see successful responses.
   */
  async function authedFetch(url: string, init?: RequestInit): Promise<Response> {
    const o = flatten(url, init);
    let res = await send(o, await opts.getToken());
    if (res.status === 401) {
      const renewal = await opts.renew();
      if (renewal.status === 'renewed') res = await send(o, renewal.token);
      if (res.status === 401) {
        if (renewal.status === 'unreachable') opts.onRenewUnreachable?.();
        else if (renewal.status === 'refused' || (opts.signInOnRefusedToken ?? true)) await opts.onAuthFailure();
        throw await readApiError(res);
      }
    }
    if (!res.ok) throw await readApiError(res);
    return res;
  }

  return {
    /** Sends `path` (after /api/v1, query string included) through the auth path; used by the generated clients. */
    raw: (path: string, init: RequestInit) => authedFetch(new URL(`/api/v1${path}`, opts.baseUrl).toString(), init),
  };
}

/** JSON in and out through `client`; the one place that decides how a generated request is sent. */
export async function sendJson<T>(client: ApiClient, path: string, init: RequestInit): Promise<T> {
  // Generated code passes headers as a plain object, which is what the client's auth path expects.
  const headers = { ...(init.headers as Record<string, string> | undefined) };
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'accept')) headers.Accept = 'application/json';
  const res = await client.raw(path, { ...init, headers });
  if (res.status === 204 || res.status === 202) return undefined as T;
  return (await res.json()) as T;
}
