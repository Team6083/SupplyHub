import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, sendJson } from './client';
import { recordBuild, resetBuilds, useBackendBuilds } from './builds';
import { act, renderHook } from '@testing-library/react';

const res = (h: Record<string, string>) => new Response('{}', { headers: h });
beforeEach(resetBuilds);

describe('backend builds', () => {
  it('records a backend\'s version and commit from its response headers', () => {
    const { result } = renderHook(() => useBackendBuilds());
    act(() => recordBuild('partbook', res({ 'X-App-Version': '1.2.0', 'X-App-Commit': 'abc' })));
    expect(result.current.partbook).toEqual({ version: '1.2.0', commit: 'abc' });
  });
  it('keeps what is known when a later answer has no headers, and shows nulls when they were never readable', () => {
    recordBuild('partbook', res({ 'X-App-Version': '1.2.0' }));
    recordBuild('partbook', res({}));
    const { result } = renderHook(() => useBackendBuilds());
    expect(result.current.partbook).toEqual({ version: '1.2.0', commit: null });
    resetBuilds();
    recordBuild('other', res({}));
    expect(renderHook(() => useBackendBuilds()).result.current.other).toEqual({ version: null, commit: null });
  });
  it('is fed by the client for every response, errors included', async () => {
    const seen = vi.fn();
    const f = vi.fn(async () => new Response('{"error":{"code":"x","message":"m"}}', { status: 500, headers: { 'X-App-Commit': 'zzz' } }));
    const c = createApiClient({ baseUrl: 'https://a.example.org', getToken: () => 't', renew: async () => ({ status: 'refused' }), onAuthFailure: vi.fn(), fetchImpl: f as unknown as typeof fetch, onResponse: seen });
    await sendJson(c, '/x', {}).catch(() => undefined);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
