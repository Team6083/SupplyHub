import { ErrorResponse, UserManager, WebStorageStateStore, type SigninSilentArgs, type User } from 'oidc-client-ts';
import { BASE_PATH, withBase, type AppConfig } from '../config';
import { TabStorage } from './tabStorage';

/** Carried through the OIDC `state` so the callback can return to where sign-in started. */
export interface SigninState {
  returnTo: string;
}

/** Router path of the OIDC callback, relative to the base path. */
export const CALLBACK_PATH = '/auth/callback';

/**
 * Public client, Authorization Code flow with PKCE (oidc-client-ts always uses S256 for the
 * code flow):
 * - the user with its tokens is kept per tab (userStore = TabStorage, sessionStorage), so a reload
 *   does not go through the IdP. The state store keeps the library default (localStorage): it only
 *   holds the PKCE verifier and SigninState across the redirect, never tokens.
 * - automaticSilentRenew renews with the refresh token only (RefreshOnlyUserManager); a failed
 *   renew surfaces as silentRenewError. The app signs in again only when the failure is definitive
 *   (isDefinitiveRenewError), otherwise it stays on the page and retries.
 */
export function createUserManager(config: AppConfig, origin = window.location.origin, base = BASE_PATH): UserManager {
  return new RefreshOnlyUserManager({
    authority: config.oidc.authority,
    client_id: config.oidc.clientId,
    redirect_uri: `${origin}${withBase(CALLBACK_PATH, base)}`,
    post_logout_redirect_uri: `${origin}${withBase('/', base)}`,
    response_type: 'code',
    scope: config.oidc.scope,
    userStore: new WebStorageStateStore({ store: new TabStorage() }),
    automaticSilentRenew: true,
  });
}

const managers = new WeakMap<AppConfig, UserManager>();

/**
 * One UserManager per config: each renews on its own timer, and a second one (StrictMode calls useMemo twice) would
 * spend the same stored refresh token again.
 */
export function userManagerFor(config: AppConfig): UserManager {
  const manager = managers.get(config) ?? createUserManager(config);
  managers.set(config, manager);
  return manager;
}

/**
 * oidc-client-ts falls back to a hidden iframe (prompt=none) when the user has no refresh token.
 * The app renews with the refresh token only, so that fallback is refused here.
 *
 * Renewals are single-flight: the library's automatic renewal and the app's own share one request, because a second
 * one would spend the same single-use refresh token and be refused (likely right after the computer wakes up).
 */
export class RefreshOnlyUserManager extends UserManager {
  private silentRenewal: Promise<User | null> | null = null;

  override signinSilent(args?: SigninSilentArgs): Promise<User | null> {
    this.silentRenewal ??= this.refresh(args).finally(() => {
      this.silentRenewal = null;
    });
    return this.silentRenewal;
  }

  private async refresh(args?: SigninSilentArgs): Promise<User | null> {
    const user = await this.getUser();
    if (!user?.refresh_token) throw new NoRefreshTokenError('No refresh token: iframe-based silent renew is disabled');
    return super.signinSilent(args);
  }
}

export class NoRefreshTokenError extends Error {}

/** OAuth error codes that say the identity provider is having trouble, not that it refused the refresh token. */
const TRANSIENT_OAUTH_ERRORS = new Set(['server_error', 'temporarily_unavailable', 'unknown_error']);

/**
 * Whether a failed renewal means only a new sign-in can help: there is no refresh token, or the token endpoint
 * answered with an OAuth error (invalid_grant, ...). Anything else (no network, a timeout, a 5xx, a proxy's error
 * page) may pass, so the renewal is worth retrying; redirecting then would lose the page, maybe to a browser's
 * offline page.
 */
export function isDefinitiveRenewError(error: unknown): boolean {
  if (error instanceof NoRefreshTokenError) return true;
  return error instanceof ErrorResponse && !TRANSIENT_OAUTH_ERRORS.has(error.error ?? '');
}

/** The current browser location (path, query, hash), used as the post-login return target. */
export function currentRoute(loc: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location): string {
  return `${loc.pathname}${loc.search}${loc.hash}`;
}

export function isCallbackPath(pathname = window.location.pathname, base = BASE_PATH): boolean {
  return pathname === withBase(CALLBACK_PATH, base);
}

/**
 * Validates a return target from the OIDC state: same-origin, inside the base path, and not the
 * callback itself (which would loop). Anything else becomes the app root.
 */
export function safeReturnTo(value: unknown, base = BASE_PATH): string {
  const root = withBase('/', base);
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return root;
  if (!value.startsWith(root) && value !== root.replace(/\/$/, '')) return root;
  const path = value.split(/[?#]/, 1)[0];
  if (path === withBase(CALLBACK_PATH, base)) return root;
  return value;
}

/** Reads SigninState.returnTo from whatever the callback user carried. */
export function returnToFromState(state: unknown, base = BASE_PATH): string {
  const returnTo = state && typeof state === 'object' ? (state as Partial<SigninState>).returnTo : undefined;
  return safeReturnTo(returnTo, base);
}
