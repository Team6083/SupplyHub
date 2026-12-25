import { REDIRECT_AT_KEY } from './session';

/**
 * An explicit sign-out: drops what this app keeps in the browser for a signed-in user (the sign-in loop guard), then
 * signs out at the provider. The stored tokens are left to signoutRedirect: it reads the user for id_token_hint and then
 * removes it before it builds the request, so they are gone even when the redirect fails.
 */
export function signOut(signoutRedirect: () => Promise<void>): Promise<void> {
  try {
    sessionStorage.removeItem(REDIRECT_AT_KEY);
  } catch {
    /* no storage: nothing to clear, still sign out */
  }
  return signoutRedirect();
}
