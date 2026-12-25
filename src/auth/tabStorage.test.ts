import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks } from '../test/fakeLocks';
import { createTabClaim, TAB_ID_KEY, TabStorage } from './tabStorage';

const USER = 'oidc.user:https://sso.example.org:supplyhub-web';

/** A page of this tab: its own claim over the tab's sessionStorage. */
const page = (locks: LockManager | undefined, store: () => Storage = () => sessionStorage) =>
  new TabStorage(createTabClaim(store, () => locks));

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('TabStorage', () => {
  it('claims the tab once and keeps the user in sessionStorage', async () => {
    const locks = fakeLocks();
    const claim = createTabClaim(() => sessionStorage, () => locks);
    const [a, b] = [new TabStorage(claim), new TabStorage(claim)];
    await Promise.all([a.setItem(USER, 'u'), b.getItem(USER)]);
    expect(sessionStorage.getItem(USER)).toBe('u');
    expect(await b.getItem(USER)).toBe('u');
    expect([...locks.held]).toEqual([`sh.tab:${sessionStorage.getItem(TAB_ID_KEY)}`]);
  });

  it('keeps id and user over a reload whose old page releases the lock late', async () => {
    const locks = fakeLocks();
    await page(locks).setItem(USER, 'u');
    const id = sessionStorage.getItem(TAB_ID_KEY);
    setTimeout(() => locks.release(`sh.tab:${id}`), 50);
    expect(await page(locks).getItem(USER)).toBe('u');
    expect(sessionStorage.getItem(TAB_ID_KEY)).toBe(id);
  });

  it('drops the copied user and takes a new id in a duplicated tab', async () => {
    const locks = fakeLocks();
    await page(locks).setItem(USER, 'u');
    sessionStorage.setItem('other', 'kept');
    const id = sessionStorage.getItem(TAB_ID_KEY);
    expect(await page(locks).getItem(USER)).toBeNull();
    expect(sessionStorage.getItem(USER)).toBeNull();
    expect(sessionStorage.getItem('other')).toBe('kept');
    expect(sessionStorage.getItem(TAB_ID_KEY)).not.toBe(id);
    expect(locks.held.size).toBe(2);
  });

  it('drops a stored user that has no tab id', async () => {
    sessionStorage.setItem(USER, 'u');
    expect(await page(fakeLocks()).getItem(USER)).toBeNull();
    expect(sessionStorage.getItem(USER)).toBeNull();
  });

  it('keeps tokens in memory only without Web Locks', async () => {
    sessionStorage.setItem(USER, 'old');
    const storage = page(undefined);
    expect(await storage.getItem(USER)).toBeNull();
    await storage.setItem(USER, 'u');
    expect(await storage.getItem(USER)).toBe('u');
    expect(sessionStorage.length).toBe(0);
  });

  it('falls back to memory when sessionStorage is unavailable', async () => {
    const storage = page(fakeLocks(), () => {
      throw new Error('SecurityError');
    });
    await storage.setItem(USER, 'u');
    expect(await storage.getItem(USER)).toBe('u');
    await storage.removeItem(USER);
    expect(await storage.getItem(USER)).toBeNull();
  });

  it('falls back to memory on a full quota, without leaving the stale value', async () => {
    const storage = page(fakeLocks());
    await storage.setItem(USER, 'old');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    await storage.setItem(USER, 'new');
    expect(await storage.getItem(USER)).toBe('new');
    expect(sessionStorage.getItem(USER)).toBeNull();
    expect(await storage.length).toBe(2); // the tab id and the user
  });
});
