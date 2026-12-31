import { ApiError } from '@team6083/ui';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient, sendJson, type RenewResult } from './client';
import { createPartbookClient } from './partbook/client';
import { createProcurementHubClient } from './procurementHub/client';
import { getGetMeQueryKey, getListCompaniesQueryKey, getListPartsQueryKey, listCompanies, updateCompany } from './partbook/generated/endpoints';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const unauthenticated = () => json(401, { error: { code: 'unauthenticated', message: 'x' } });

function setup(responses: Response[]) {
  const fetchImpl = vi.fn(async (_u: RequestInfo | URL, _i?: RequestInit) => {
    const r = responses.shift();
    if (!r) throw new Error('no more responses');
    return r;
  });
  const onAuthFailure = vi.fn();
  const onRenewUnreachable = vi.fn();
  const renew = vi.fn(async (): Promise<RenewResult> => ({ status: 'renewed', token: 'new-token' }));
  const auth = { getToken: () => 'old-token', renew, onAuthFailure, onRenewUnreachable, fetchImpl: fetchImpl as unknown as typeof fetch };
  const client = createPartbookClient('https://partbook.example.org', auth); // also the client the generated code sends through
  return { client, fetchImpl, renew, onAuthFailure, onRenewUnreachable };
}
const headersOf = (fetchImpl: ReturnType<typeof setup>['fetchImpl'], n = 0) => fetchImpl.mock.calls[n]![1]!.headers as Record<string, string>;

describe('api client', () => {
  it('prefixes /api/v1 to the backend origin and adds the bearer token', async () => {
    const { client, fetchImpl } = setup([json(200, { ok: 1 })]);
    await sendJson(client, '/x?a=1', { method: 'GET' });
    expect(fetchImpl.mock.calls[0]![0]).toBe('https://partbook.example.org/api/v1/x?a=1');
    expect(headersOf(fetchImpl)).toMatchObject({ Authorization: 'Bearer old-token', Accept: 'application/json' });
  });

  it('parses the error envelope', async () => {
    const { client } = setup([json(409, { error: { code: 'in_use', message: 'm', details: { affectedSupplierParts: 2 } } })]);
    const err = await sendJson(client, '/x', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'in_use', message: 'm', details: { affectedSupplierParts: 2 } });
  });

  it('keeps the blockers of a blocked_by_dependency', async () => {
    const details = { blockers: [{ objectType: 'supplier_part', count: 7, sample: [{ id: '65f0c1a2b3c4d5e6f7a8b9c0', label: '311-10K' }] }] };
    const { client } = setup([json(409, { error: { code: 'blocked_by_dependency', message: 'm', details } })]);
    const err = await sendJson(client, '/x', {}).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, code: 'blocked_by_dependency', details });
  });

  it('renews once on 401 and retries with the new token', async () => {
    const { client, renew, fetchImpl, onAuthFailure } = setup([unauthenticated(), json(200, { ok: true })]);
    await expect(sendJson(client, '/x', {})).resolves.toEqual({ ok: true });
    expect(renew).toHaveBeenCalledTimes(1);
    expect(headersOf(fetchImpl, 1).Authorization).toBe('Bearer new-token');
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it('signs in again, without looping, when the retry is still 401', async () => {
    const { client, fetchImpl, onAuthFailure, renew } = setup([unauthenticated(), unauthenticated()]);
    await expect(sendJson(client, '/x', {})).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(renew).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('only fails the request when the renewal could not reach the identity provider', async () => {
    const { client, renew, onAuthFailure, onRenewUnreachable, fetchImpl } = setup([unauthenticated()]);
    renew.mockResolvedValueOnce({ status: 'unreachable' });
    await expect(sendJson(client, '/x', {})).rejects.toMatchObject({ status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(onRenewUnreachable).toHaveBeenCalledTimes(1);
  });

  it('signs in again when renewal is refused', async () => {
    const { client, renew, onAuthFailure, fetchImpl } = setup([unauthenticated()]);
    renew.mockResolvedValueOnce({ status: 'refused' });
    await expect(sendJson(client, '/x', {})).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('answers undefined for 204 and 202', async () => {
    const { client } = setup([new Response(null, { status: 204 }), new Response(null, { status: 202 })]);
    expect(await sendJson(client, '/x', { method: 'DELETE' })).toBeUndefined();
    expect(await sendJson(client, '/x', { method: 'POST' })).toBeUndefined();
  });

  it('does not share state between clients: each has its own base URL over the shared auth', async () => {
    const a = vi.fn(async (_u: RequestInfo | URL) => json(200, {}));
    const b = vi.fn(async (_u: RequestInfo | URL) => json(200, {}));
    const auth = { getToken: () => 't', renew: async (): Promise<RenewResult> => ({ status: 'refused' }), onAuthFailure: vi.fn() };
    const ca = createApiClient({ ...auth, baseUrl: 'https://a.example.org', fetchImpl: a as unknown as typeof fetch });
    const cb = createApiClient({ ...auth, baseUrl: 'https://b.example.org', fetchImpl: b as unknown as typeof fetch });
    await sendJson(ca, '/x', {});
    await sendJson(cb, '/y', {});
    expect(a.mock.calls[0]![0]).toBe('https://a.example.org/api/v1/x');
    expect(b.mock.calls[0]![0]).toBe('https://b.example.org/api/v1/y');
  });
});

describe('a 401 from the optional purchasing backend', () => {
  function hub(responses: Response[], renewal: RenewResult) {
    const onAuthFailure = vi.fn();
    const fetchImpl = vi.fn(async () => responses.shift()!);
    const client = createProcurementHubClient('https://hub.example.org', {
      getToken: () => 'old-token', renew: async () => renewal, onAuthFailure, fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    return { client, onAuthFailure, fetchImpl };
  }

  it('only fails the request when a renewed token is still refused', async () => {
    const { client, onAuthFailure, fetchImpl } = hub([unauthenticated(), unauthenticated()], { status: 'renewed', token: 'new-token' });
    await expect(sendJson(client, '/me', {})).rejects.toMatchObject({ status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it('signs in again when renewal is refused', async () => {
    const { client, onAuthFailure } = hub([unauthenticated()], { status: 'refused' });
    await expect(sendJson(client, '/me', {})).rejects.toMatchObject({ status: 401 });
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });
});

describe('generated partbook code', () => {
  it('sends requests through the partbook client without the /partbook prefix, query string kept', async () => {
    const { fetchImpl } = setup([json(200, { items: [], nextCursor: null })]);
    await listCompanies({ isSupplier: true, q: 'acme' });
    expect(fetchImpl.mock.calls[0]![0]).toBe('https://partbook.example.org/api/v1/companies?isSupplier=true&q=acme');
    expect(headersOf(fetchImpl)).toMatchObject({ Authorization: 'Bearer old-token', Accept: 'application/json' });
  });

  it('sends If-Match and the JSON body of a write, and resends both after a renewal', async () => {
    const company = { id: 'c1', version: 3 };
    const { fetchImpl, renew } = setup([unauthenticated(), json(200, company, { ETag: '"3"' })]);
    await expect(updateCompany('c1', { name: 'Acme' }, { 'If-Match': '"2"' })).resolves.toEqual(company);
    expect(renew).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[1]!;
    expect(url).toBe('https://partbook.example.org/api/v1/companies/c1');
    expect(init!.method).toBe('PATCH');
    expect(init!.headers).toMatchObject({ Authorization: 'Bearer new-token', 'If-Match': '"2"' });
    expect(JSON.parse(String(init!.body))).toEqual({ name: 'Acme' });
  });

  it('throws ApiError with the code of a version conflict', async () => {
    setup([json(412, { error: { code: 'version_conflict', message: 'm', details: { version: 4 } } })]);
    await expect(updateCompany('c1', {}, { 'If-Match': '"2"' })).rejects.toMatchObject({ status: 412, code: 'version_conflict', details: { version: 4 } });
  });

  it('prefixes every query key with /partbook, so a second backend never collides in the shared cache', () => {
    expect(getGetMeQueryKey()).toEqual(['/partbook/me']);
    expect(getListCompaniesQueryKey({ q: 'a' })).toEqual(['/partbook/companies', { q: 'a' }]);
    expect(getListPartsQueryKey({ q: 'a' })).toEqual(['/partbook/parts', { q: 'a' }]);
  });
});
