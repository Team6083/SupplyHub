import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { vi } from 'vitest';
import { ApiContext } from '../api/context';
import { createPartbookClient } from '../api/partbook/client';
import { createProcurementHubClient } from '../api/procurementHub/client';
import { createScantallyClient } from '../api/scantally/client';
import type { Batch, Item, Me, Team, TeamMember } from '../api/procurementHub/types';
import { TestProviders } from './render';

type Handler = (body: unknown, url: URL, headers: Record<string, string>) => unknown;
/**
 * Routes are "METHOD /path" (path as the backend sees it, without query); one prefixed with the backend's name
 * ("partbook GET /me") answers that backend only and wins over the plain one.
 */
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

type Backend = 'partbook' | 'procurementHub' | 'scantally';

export interface Call {
  service: Backend;
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Record<string, string>;
}

const HOSTS: Record<Backend, string> = { partbook: 'https://partbook.example.org', procurementHub: 'https://hub.example.org', scantally: 'https://scan.example.org' };

/** The clients of the backends over one fake fetch, so pages exercise the same request code as in production. */
export function fakeApi(routes: Routes) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const service = (Object.keys(HOSTS) as Backend[]).find((s) => HOSTS[s] === url.origin) ?? 'partbook';
    calls.push({ service, method, path, query: url.searchParams, body, headers });
    const own = `${service} ${method} ${path}`;
    const key = own in routes ? own : `${method} ${path}`;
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
  const auth = {
    getToken: () => 'token',
    renew: async () => ({ status: 'refused' as const }),
    onAuthFailure: () => undefined,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  };
  const partbook = createPartbookClient(HOSTS.partbook, auth);
  const procurementHub = createProcurementHubClient(HOSTS.procurementHub, auth);
  const scantally = createScantallyClient(HOSTS.scantally, auth);
  return { partbook, procurementHub, scantally, calls, fetchImpl };
}

function renderOver(ui: ReactElement, api: ReturnType<typeof fakeApi>, services: Backend[], wrap: (children: ReactNode) => ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const clients = Object.fromEntries(services.map((s) => [s, api[s]]));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <ApiContext.Provider value={clients}>
        <TestProviders>{wrap(children)}</TestProviders>
      </ApiContext.Provider>
    </QueryClientProvider>
  );
  return { ...api, qc, ...render(ui, { wrapper }) };
}

/** A deployment with the part catalog only: purchasing is not configured, so nothing is ever requested from it. */
export function renderWithApi(ui: ReactElement, routes: Routes, wrap: (children: ReactNode) => ReactNode = (c) => c) {
  return renderOver(ui, fakeApi(routes), ['partbook'], wrap);
}

/** A deployment with purchasing too, for its pages. */
export function renderWithHub(ui: ReactElement, routes: Routes, wrap: (children: ReactNode) => ReactNode = (c) => c) {
  return renderOver(ui, fakeApi(routes), ['partbook', 'procurementHub'], wrap);
}

/** Purchasing with scan results to fill new deliveries from. */
export function renderWithScan(ui: ReactElement, routes: Routes) {
  return renderOver(ui, fakeApi(routes), ['partbook', 'procurementHub', 'scantally'], (c) => c);
}

const at = '2026-01-01T00:00:00Z';

export function team(over: Partial<Team> = {}): Team {
  return {
    id: 't1', slug: 'robotics', name: 'Robotics', description: '', visibility: 'members', locale: 'en',
    priorityLabels: null, enabledPriorities: [1, 2, 3, 4, 5], subgroups: [{ id: 'g1', name: 'Mechanical', aliases: ['Mech'], active: true }, { id: 'g2', name: 'Electrical', aliases: [], active: true }],
    archived: false, createdAt: at, updatedAt: at, version: 3, ...over,
  };
}

export function me(over: Partial<Me> = {}): Me {
  return {
    id: 'u1', username: 'alice', email: 'alice@example.org', displayName: 'Alice', locale: null, notificationPrefs: null,
    createdAt: at, updatedAt: at, version: 1, isSystemAdmin: false, isPurchaser: false, isReceiver: false,
    memberships: [{ teamId: 't1', slug: 'robotics', name: 'Robotics', role: 'admin', ssoRole: '', manualRole: 'admin', ssoSubgroupId: null, defaultSubgroupId: 'g1', effectiveSubgroupId: 'g1' }],
    ...over,
  };
}

export function member(id: string, name: string): TeamMember {
  return { userId: id, username: name.toLowerCase(), displayName: name, email: `${name.toLowerCase()}@example.org`, ssoRole: '', manualRole: 'member', effectiveRole: 'member', ssoSubgroupId: null, defaultSubgroupId: '', effectiveSubgroupId: null, version: 1 };
}

export function batch(over: Partial<Batch> = {}): Batch {
  return {
    id: 'b1', teamId: 't1', number: 7, title: 'Spring order', description: 'Parts for the arm', status: 'reviewing', origin: 'created',
    createdBy: 'u1', deadline: '2026-03-01T16:30:00Z', assignments: { approvers: ['u1'], purchasers: [] }, reviewConfirmation: null,
    visibilityOverride: '', statusReason: '', statusChangedAt: at, createdAt: at, updatedAt: at, version: 2, ...over,
  };
}

export function item(seqNo: number, over: Partial<Item> = {}): Item {
  return {
    id: `i${seqNo}`, teamId: 't1', batchId: 'b1', seqNo, requesterId: 'u1', subgroupId: 'g1', name: `Item ${seqNo}`, vendorId: null, vendorName: 'Acme', sku: '',
    quantity: 1, estimatedUnitPrice: { amount: '10', currency: 'USD' }, priority: 3, purpose: '', notes: '', productUrl: '', neededBy: null,
    status: 'pending', review: null, firstReviewedAt: null, relatedItemId: null, resubmitNote: '', lookup: null, unpurchasable: null, external: null, fulfillment: null, plannedQuantity: 0, toPurchaseQuantity: 0,
    orderedQuantity: 0, receivedQuantity: 0, costBase: null, customFields: null, createdAt: at, updatedAt: at, version: 1, ...over,
  };
}
