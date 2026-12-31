import type { User, UserManager } from 'oidc-client-ts';
import type { RenewResult } from '../api/client';
import { currentRoute, isDefinitiveRenewError, type SigninState } from './oidc';

/**
 * A 401 that survives one renew + retry starts a new sign-in. If the API keeps rejecting fresh
 * tokens (e.g. a wrong audience), the IdP's SSO session would bounce the browser forever, so a
 * second API-triggered redirect within this window shows the "session rejected" page instead.
 */
export const REDIRECT_COOLDOWN_MS = 60_000;
export const REDIRECT_AT_KEY = 'sh.authRedirectAt';

/** Delay before the first retry of a renewal that could not reach the identity provider; it doubles up to the maximum. */
export const RETRY_FIRST_MS = 5_000;
export const RETRY_MAX_MS = 60_000;

type Manager = Pick<UserManager, 'getUser' | 'signinSilent' | 'signinRedirect'>;

export interface SessionDeps {
  now?: () => number;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  location?: () => string;
}

/** Glue between the UserManager and code outside React (the API client). */
export function createSession(manager: Manager, deps: SessionDeps = {}) {
  const now = deps.now ?? Date.now;
  const location = deps.location ?? (() => currentRoute());
  const storage = deps.storage === undefined ? safeSessionStorage() : deps.storage;
  let renewing: Promise<RenewResult> | null = null;
  let stopLoop: (() => void) | null = null;
  let rejected = false;
  const listeners = new Set<() => void>();
  const recoveredListeners = new Set<() => void>();
  const refusedListeners = new Set<() => void>();

  function signinRedirect(returnTo = location()): Promise<void> {
    const state: SigninState = { returnTo };
    return manager.signinRedirect({ state });
  }

  /** One refresh-token renewal shared by every concurrent caller; never rejects. */
  function renew(): Promise<RenewResult> {
    renewing ??= (async (): Promise<RenewResult> => {
      const user: User | null = await manager.getUser();
      if (!user?.refresh_token) return { status: 'refused' }; // never fall back to an iframe
      const token = (await manager.signinSilent())?.access_token;
      return token ? { status: 'renewed', token } : { status: 'refused' };
    })()
      .catch((e: unknown): RenewResult => ({ status: isDefinitiveRenewError(e) ? 'refused' : 'unreachable' }))
      .finally(() => {
        renewing = null;
      });
    return renewing;
  }

  /**
   * Renews again on the `online` event and at growing intervals, until that succeeds or is refused. Call it after an
   * 'unreachable' renewal; while a loop runs, further calls do nothing.
   */
  function retryRenewal(): void {
    if (stopLoop) return;
    let delay = RETRY_FIRST_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        delay = Math.min(delay * 2, RETRY_MAX_MS);
        void attempt();
      }, delay);
    };
    const attempt = async () => {
      clearTimeout(timer);
      const { status } = await renew();
      if (stopLoop !== stop) return; // stopped meanwhile
      if (status === 'unreachable') schedule();
      else if (status === 'renewed') renewalSucceeded();
      else {
        stop();
        refusedListeners.forEach((l) => l());
      }
    };
    const onOnline = () => {
      delay = RETRY_FIRST_MS;
      void attempt();
    };
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      stopLoop = null;
    };
    stopLoop = stop;
    window.addEventListener('online', onOnline);
    schedule();
  }

  function stopRetrying(): void {
    stopLoop?.();
  }

  /** Also called when the library's own renewal succeeds: the loop has nothing left to do. */
  function renewalSucceeded(): void {
    if (!stopLoop) return;
    stopLoop();
    recoveredListeners.forEach((l) => l());
  }

  function listen(set: Set<() => void>, listener: () => void): () => void {
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  return {
    async getToken(): Promise<string | undefined> {
      // An expired token is still sent: the 401 path renews and retries.
      return (await manager.getUser())?.access_token;
    },

    renew,
    retryRenewal,
    stopRetrying,
    renewalSucceeded,
    /** A renewal succeeded after the retry loop had started. */
    onRecovered: (listener: () => void) => listen(recoveredListeners, listener),
    /** The retry loop reached the identity provider and was refused: only a new sign-in can help. */
    onRetryRefused: (listener: () => void) => listen(refusedListeners, listener),

    signinRedirect,

    /** The API rejected the best token we have: sign in again, unless that just happened. */
    async onAuthFailure(): Promise<void> {
      const t = now();
      try {
        const last = Number(storage?.getItem(REDIRECT_AT_KEY));
        if (last && t - last >= 0 && t - last < REDIRECT_COOLDOWN_MS) {
          rejected = true;
          listeners.forEach((l) => l());
          return;
        }
        storage?.setItem(REDIRECT_AT_KEY, String(t));
      } catch {
        /* no storage: no loop guard, still sign in */
      }
      await signinRedirect();
    },

    isRejected: () => rejected,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type Session = ReturnType<typeof createSession>;

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
