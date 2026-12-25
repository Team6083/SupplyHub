import type { AsyncStorage } from 'oidc-client-ts';

export const TAB_ID_KEY = 'sh.tabId';
/** WebStorageStateStore's prefix and the UserManager's key: the entries that hold tokens. */
const USER_PREFIX = 'oidc.user:';
/** A reload's old page can take a moment to release its lock. */
const LOCK_TIMEOUT_MS = 300;

/** Resolves to the storage this page may keep tokens in, or null when they have to stay in memory. */
export type TabClaim = () => Promise<Storage | null>;

/**
 * A duplicated tab (also window.open) starts with a copy of sessionStorage, and two tabs must not share a single-use
 * refresh token. So each tab has an id and holds a Web Lock named after it while the page lives: a page that cannot get
 * the lock is a copy, which drops the copied tokens and signs in itself. Claimed once per returned function.
 */
export function createTabClaim(
  storage: () => Storage = () => window.sessionStorage,
  locks: () => LockManager | undefined = () => navigator.locks,
): TabClaim {
  let claimed: Promise<Storage | null> | undefined;
  return () => (claimed ??= claim(storage, locks()).catch(() => null));
}

async function claim(storage: () => Storage, locks: LockManager | undefined): Promise<Storage | null> {
  const store = storage();
  const id = store.getItem(TAB_ID_KEY);
  // Without locks (insecure context) a copy cannot be told apart, so nothing is kept.
  if (locks && id && (await hold(locks, id))) return store;
  dropUsers(store);
  if (!locks) return null;
  const fresh = crypto.randomUUID();
  store.setItem(TAB_ID_KEY, fresh);
  return (await hold(locks, fresh)) ? store : null;
}

function hold(locks: LockManager, id: string): Promise<boolean> {
  return new Promise((resolve) => {
    locks
      .request(`sh.tab:${id}`, { signal: AbortSignal.timeout(LOCK_TIMEOUT_MS) }, () => {
        resolve(true);
        return new Promise<never>(() => undefined); // held until the page goes away
      })
      .catch(() => resolve(false));
  });
}

function dropUsers(store: Storage): void {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
  for (const key of keys) if (key?.startsWith(USER_PREFIX)) store.removeItem(key);
}

// One per page: a second storage instance (StrictMode) must not take this page for a copy of itself.
const pageClaim = createTabClaim();

/** sessionStorage for the signed-in user, so a reload keeps it; memory where that is unsafe or fails (quota). */
export class TabStorage implements AsyncStorage {
  private readonly memory = new Map<string, string>();

  constructor(private readonly claim: TabClaim = pageClaim) {}

  get length(): Promise<number> {
    return this.keys().then((k) => k.length);
  }

  async key(index: number): Promise<string | null> {
    return (await this.keys())[index] ?? null;
  }

  async getItem(key: string): Promise<string | null> {
    const store = await this.claim();
    return this.memory.get(key) ?? attempt(() => store?.getItem(key)) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    const store = await this.claim();
    try {
      if (!store) throw new Error('memory only');
      store.setItem(key, value);
      this.memory.delete(key);
    } catch {
      this.memory.set(key, value);
      attempt(() => store?.removeItem(key)); // the old value is stale: its refresh token is used up
    }
  }

  async removeItem(key: string): Promise<void> {
    const store = await this.claim();
    this.memory.delete(key);
    attempt(() => store?.removeItem(key));
  }

  async clear(): Promise<void> {
    for (const key of await this.keys()) await this.removeItem(key);
  }

  private async keys(): Promise<string[]> {
    const store = await this.claim();
    const kept = attempt(() => store && Array.from({ length: store.length }, (_, i) => store.key(i) ?? '')) ?? [];
    return [...new Set([...kept, ...this.memory.keys()])];
  }
}

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}
