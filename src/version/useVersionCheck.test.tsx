import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchDeployedCommit, isOutdated, useVersionCheck } from './useVersionCheck';

const ok = (commit: unknown) => vi.fn(async () => new Response(JSON.stringify({ commit, builtAt: 'x' }), { status: 200 })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
afterEach(() => vi.useRealTimers());

describe('fetchDeployedCommit', () => {
  it('reads the commit and revalidates with cache: no-cache', async () => {
    const f = ok(' abc123 ');
    expect(await fetchDeployedCommit(f, '/version.json')).toBe('abc123');
    expect(f).toHaveBeenCalledWith('/version.json', { cache: 'no-cache' });
  });
  it.each([
    ['a missing file', vi.fn(async () => new Response('', { status: 404 }))],
    ['the SPA fallback (HTML)', vi.fn(async () => new Response('<html>', { status: 200 }))],
    ['a network error', vi.fn(async () => { throw new Error('offline'); })],
    ['a body without a commit', vi.fn(async () => new Response('{}', { status: 200 }))],
  ])('is undefined for %s, so no reload is asked for', async (_n, f) => {
    expect(await fetchDeployedCommit(f as unknown as typeof fetch, '/version.json')).toBeUndefined();
  });
});

describe('isOutdated', () => {
  it('is true only for a known, different commit; a dev build never is', () => {
    expect(isOutdated('a', 'b')).toBe(true);
    expect(isOutdated('a', 'a')).toBe(false);
    expect(isOutdated('a', undefined)).toBe(false);
    expect(isOutdated('unknown', 'b')).toBe(false);
  });
});

describe('useVersionCheck', () => {
  it('stays false while the deployed commit is the running one', async () => {
    const f = ok('a');
    const { result } = renderHook(() => useVersionCheck('a', 60_000, f));
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });
  it('turns true when /version.json names another commit', async () => {
    const { result } = renderHook(() => useVersionCheck('a', 60_000, ok('b')));
    await waitFor(() => expect(result.current).toBe(true));
  });
  it('polls, and notices a deploy that happens later', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let deployed = 'a';
    const f = vi.fn(async () => new Response(JSON.stringify({ commit: deployed }))) as unknown as typeof fetch;
    const { result } = renderHook(() => useVersionCheck('a', 1000, f));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current).toBe(false);
    deployed = 'b';
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(result.current).toBe(true);
  });
  it('does nothing for a build of unknown commit', async () => {
    const f = ok('b');
    const { result } = renderHook(() => useVersionCheck('unknown', 10, f));
    await new Promise((r) => setTimeout(r, 30));
    expect(f).not.toHaveBeenCalled();
    expect(result.current).toBe(false);
  });
});
