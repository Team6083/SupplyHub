import { REDIRECT_AT_KEY } from './session';

/**
 * An explicit sign-out: drops what this app keeps in the browser for a signed-in user (the sign-in loop guard), then
 * signs out at the provider. Tokens are never stored, so there is nothing else to remove.
 */
export function signOut(signoutRedirect: () => Promise<void>): Promise<void> {
  try {
    sessionStorage.removeItem(REDIRECT_AT_KEY);
  } catch {
    /* no storage: nothing to clear, still sign out */
  }
  return signoutRedirect();
}
