import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { PASSWORD, storageStatePath, users, type UserKey } from './env';

/** Fills in the Keycloak login form the browser was redirected to. */
export async function signInOnKeycloak(page: Page, user: UserKey): Promise<void> {
  await expect(page).toHaveURL(/^http:\/\/keycloak:18180\/realms\/example\/protocol\/openid-connect\/auth/);
  await page.getByLabel('Username or email').fill(users[user].username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
}

/** The signed-in shell is up: the header's account menu shows the user's name. */
export async function expectSignedIn(page: Page, user: UserKey): Promise<void> {
  await expect(page.getByRole('button', { name: users[user].name })).toBeVisible();
}

export interface Session {
  context: BrowserContext;
  page: Page;
}

/**
 * A new browser context for a user signed in by auth.setup.ts. Its stored state has no tokens (those live in
 * sessionStorage, which is not saved), so this navigation itself goes through the silent sign-in redirect.
 */
export async function openAs(browser: Browser, user: UserKey, path = '/'): Promise<Session> {
  const context = await browser.newContext({ storageState: storageStatePath(user) });
  const page = await context.newPage();
  await page.goto(path);
  await expectSignedIn(page, user);
  return { context, page };
}

/**
 * A reload without the tab's stored tokens: a new token through the SSO session, and with it a role-mapping sync in
 * procurement-hub. (A plain reload keeps the token, which still has the old groups.)
 */
export async function reloadSignedIn(page: Page, user: UserKey): Promise<void> {
  await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith('oidc.user:')) sessionStorage.removeItem(key);
  });
  await page.reload();
  await expectSignedIn(page, user);
}
