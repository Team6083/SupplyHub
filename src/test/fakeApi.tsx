import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { vi } from 'vitest';
import { ApiContext } from '../api/context';
import { createPartbookClient } from '../api/partbook/client';
import { TestProviders } from './render';

type Handler = (body: unknown, url: URL, headers: Record<string, string>) => unknown;
/** Routes are "METHOD /path" (path as partbook sees it, without query). */
export type Routes = Record<string, Handler | unknown>;

const STATUS = Symbol('status');

/** A GET /me answer of an allowed user; the roles follow the flags. */
export function meAnswer({ isMaintainer = false, isAdmin = false, ...over }: Record<string, unknown> = {}) {
  const roles = ['user', ...(isMaintainer ? ['maintainer'] : []), ...(isAdmin ? ['admin'] : [])];
  return { sub: 's', name: 'Mia', email: 'mia@example.org', roles, allowed: true, isMaintainer, isAdmin, ...over };
}

/** The answer for a user without access (the older API answers 403 missing_role instead). */
export const noAccessAnswer = (over: Record<string, unknown> = {}) => meAnswer({ email: null, roles: [], allowed: false, ...over });

/** A route result that answers with an API error envelope. */
export function apiError(status: number, code: string, details?: Record<string, unknown>) {
  return { [STATUS]: status, error: { code, message: code, details } };
}

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Record<string, string>;
}

/** The partbook client over a fake fetch, so pages exercise the same request code as in production. */
export function fakeApi(routes: Routes) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    calls.push({ method, path, query: url.searchParams, body, headers });
    const key = `${method} ${path}`;
    if (!(key in routes)) {
      return new Response(JSON.stringify({ error: { code: 'not_found', message: key } }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }
    const r = routes[key];
    const data = await (typeof r === 'function' ? (r as Handler)(body, url, headers) : r); // a handler may answer later
    const status = (data as { [STATUS]?: number } | undefined)?.[STATUS] ?? 200;
    const version = (data as { version?: number } | undefined)?.version;
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json', ...(version ? { ETag: `"${version}"` } : {}) },
    });
  });
  const partbook = createPartbookClient('https://partbook.example.org', {
    getToken: () => 'token',
    renew: async () => undefined,
    onAuthFailure: () => undefined,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { partbook, calls, fetchImpl };
}

export function renderWithApi(ui: ReactElement, routes: Routes, wrap: (children: ReactNode) => ReactNode = (c) => c) {
  const api = fakeApi(routes);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <ApiContext.Provider value={{ partbook: api.partbook }}>
        <TestProviders>{wrap(children)}</TestProviders>
      </ApiContext.Provider>
    </QueryClientProvider>
  );
  return { ...api, qc, ...render(ui, { wrapper }) };
}
