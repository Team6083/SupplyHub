import { ErrorResponse, type User } from 'oidc-client-ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSession, REDIRECT_AT_KEY, REDIRECT_COOLDOWN_MS, RETRY_FIRST_MS } from './session';

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

function setup(user: Partial<User> | null = { access_token: 'a1', refresh_token: 'r1' }) {
  const manager = {
    getUser: vi.fn(async () => user as User | null),
    signinSilent: vi.fn(async () => ({ access_token: 'a2' }) as User),
    signinRedirect: vi.fn(async () => undefined),
  };
  let clock = 1_000_000;
  const storage = memoryStorage();
  const session = createSession(manager, { now: () => clock, storage, location: () => '/parts/7?tab=review' });
  return { manager, session, storage, advance: (ms: number) => (clock += ms) };
}

describe('session', () => {
  it('hands out the current access token', async () => {
    expect(await setup().session.getToken()).toBe('a1');
    expect(await setup(null).session.getToken()).toBeUndefined();
  });

  it('renews once for concurrent callers', async () => {
    const { manager, session } = setup();
    const [a, b] = await Promise.all([session.renew(), session.renew()]);
    expect([a, b]).toEqual([{ status: 'renewed', token: 'a2' }, { status: 'renewed', token: 'a2' }]);
    expect(manager.signinSilent).toHaveBeenCalledTimes(1);
  });

  it('renews only with a refresh token (never an iframe)', async () => {
    const { manager, session } = setup({ access_token: 'a1' });
    expect(await session.renew()).toEqual({ status: 'refused' });
    expect(manager.signinSilent).not.toHaveBeenCalled();
  });

  it('tells a refused renewal from one that could not reach the identity provider', async () => {
    const { manager, session } = setup();
    manager.signinSilent.mockRejectedValueOnce(new ErrorResponse({ error: 'invalid_grant' }));
    expect(await session.renew()).toEqual({ status: 'refused' });
    manager.signinSilent.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await session.renew()).toEqual({ status: 'unreachable' });
  });

  it('signs in again with the current route in state', async () => {
    const { manager, session } = setup();
    await session.onAuthFailure();
    expect(manager.signinRedirect).toHaveBeenCalledWith({ state: { returnTo: '/parts/7?tab=review' } });
    expect(session.isRejected()).toBe(false);
  });

  it('stops redirect loops: a second failure within the cooldown shows the rejected state', async () => {
    const { manager, session, storage, advance } = setup();
    const listener = vi.fn();
    session.subscribe(listener);
    await session.onAuthFailure();
    advance(1_000);
    await session.onAuthFailure();
    expect(manager.signinRedirect).toHaveBeenCalledTimes(1);
    expect(session.isRejected()).toBe(true);
    expect(listener).toHaveBeenCalled();
    expect(storage.getItem(REDIRECT_AT_KEY)).not.toBeNull();
  });

  it('redirects again once the cooldown has passed', async () => {
    const { manager, session, advance } = setup();
    await session.onAuthFailure();
    advance(REDIRECT_COOLDOWN_MS + 1);
    await session.onAuthFailure();
    expect(manager.signinRedirect).toHaveBeenCalledTimes(2);
  });
});

describe('renewal retries', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function offline() {
    vi.useFakeTimers();
    const { manager, session } = setup();
    manager.signinSilent.mockRejectedValue(new TypeError('Failed to fetch'));
    const recovered = vi.fn();
    const refused = vi.fn();
    session.onRecovered(recovered);
    session.onRetryRefused(refused);
    session.retryRenewal();
    session.retryRenewal(); // one loop only
    return { manager, session, recovered, refused };
  }

  it('retries with backoff until the renewal succeeds, then stops', async () => {
    const { manager, recovered, refused } = offline();
    await vi.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    expect(manager.signinSilent).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    expect(manager.signinSilent).toHaveBeenCalledTimes(1);
    manager.signinSilent.mockResolvedValue({ access_token: 'a2' } as User);
    await vi.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    expect(manager.signinSilent).toHaveBeenCalledTimes(2);
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(refused).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(10 * RETRY_FIRST_MS);
    expect(manager.signinSilent).toHaveBeenCalledTimes(2);
  });

  it('retries at once when back online, and reports a refusal once', async () => {
    const { manager, recovered, refused } = offline();
    manager.signinSilent.mockRejectedValue(new ErrorResponse({ error: 'invalid_grant' }));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(10 * RETRY_FIRST_MS);
    expect(manager.signinSilent).toHaveBeenCalledTimes(1);
    expect(refused).toHaveBeenCalledTimes(1);
    expect(recovered).not.toHaveBeenCalled();
  });

  it('can be stopped', async () => {
    const { manager, session } = offline();
    session.stopRetrying();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(10 * RETRY_FIRST_MS);
    expect(manager.signinSilent).not.toHaveBeenCalled();
  });
});
