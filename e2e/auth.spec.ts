import { expect, test, type Request } from '@playwright/test';
import { expectSignedIn, signInOnKeycloak } from './support/app';
import { users } from './support/env';

const KEYCLOAK_AUTH = /^http:\/\/keycloak:18180\/realms\/example\/protocol\/openid-connect\/auth\?/;

test.describe('sign-in', () => {
  test('signs in through Keycloak, returns to the route, survives a reload and signs out', async ({ page }) => {
    // A deep link: the route travels through the OIDC state and is restored after /auth/callback.
    await page.goto('/batches?status=collecting');
    await signInOnKeycloak(page, 'alice');
    await expectSignedIn(page, 'alice');
    await expect(page).toHaveURL('/batches?status=collecting');
    await expect(page.getByRole('tab', { name: 'Batches', selected: true })).toBeVisible();

    // The tab keeps its tokens, so a reload shows the page again without going to Keycloak.
    let redirects = 0;
    const count = (r: Request) => {
      if (KEYCLOAK_AUTH.test(r.url())) redirects++;
    };
    page.on('request', count);
    await page.reload();
    await expectSignedIn(page, 'alice');
    await expect(page).toHaveURL('/batches?status=collecting');
    await expect(page.getByRole('tab', { name: 'Batches', selected: true })).toBeVisible();
    expect(redirects).toBe(0);
    page.off('request', count);

    // Sign-out ends the SSO session (signoutRedirect with post_logout_redirect_uri = app root):
    // back at the app, the next sign-in shows the Keycloak form again.
    await page.getByRole('button', { name: users.alice.name }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(KEYCLOAK_AUTH);
    await expect(page.getByLabel('Username or email')).toBeVisible();
    await page.goto('/');
    await expect(page.getByLabel('Username or email')).toBeVisible();
  });

  test('renews the access token in the background with the rotated refresh token', async ({ page }) => {
    // Keycloak issues 5-minute access tokens; oidc-client-ts renews a minute before expiry.
    // The browser clock is fast-forwarded to get there; Keycloak runs on real time.
    const refreshes: { status: number; sent: string }[] = [];
    page.on('response', async (r) => {
      const body = r.request().postData() ?? '';
      if (r.url().endsWith('/protocol/openid-connect/token') && body.includes('grant_type=refresh_token')) {
        refreshes.push({ status: r.status(), sent: new URLSearchParams(body).get('refresh_token') ?? '' });
      }
    });
    await page.clock.install();
    await page.goto('/');
    await signInOnKeycloak(page, 'carol');
    await expectSignedIn(page, 'carol');
    let redirects = 0;
    page.on('request', (r) => {
      if (KEYCLOAK_AUTH.test(r.url())) redirects++;
    });

    await page.clock.fastForward('04:30');
    await expect.poll(() => refreshes.length).toBe(1);
    await page.clock.fastForward('04:30');
    await expect.poll(() => refreshes.length).toBeGreaterThanOrEqual(2);
    // Every renewal succeeded, each with the refresh token the previous one returned (rotation:
    // Keycloak rejects a reused one).
    expect(refreshes.map((r) => r.status)).toEqual(refreshes.map(() => 200));
    expect(new Set(refreshes.map((r) => r.sent)).size).toBe(refreshes.length);

    // Still signed in, without a new redirect, and the API accepts the renewed token.
    const me = page.waitForResponse((r) => r.url().includes('/api/v1/batches'));
    await page.getByRole('banner').getByRole('link', { name: 'Purchasing' }).click();
    expect((await me).status()).toBe(200);
    await expect(page.getByRole('tab', { name: 'Batches', selected: true })).toBeVisible();
    expect(redirects).toBe(0);
  });
});
