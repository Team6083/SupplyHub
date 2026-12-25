import { test as setup } from '@playwright/test';
import { signInOnKeycloak, expectSignedIn } from './support/app';
import { API_URL, SIGNED_IN_USERS, storageStatePath } from './support/env';

// Signs each user in once through the real Keycloak login form and stores their Keycloak SSO cookie for the other
// tests. Tokens are not carried over: the SPA keeps them in sessionStorage, which storageState does not save. The wait
// for procurement-hub's /me makes sure it has the user's record, so they can be picked as team admins and members.
for (const user of SIGNED_IN_USERS) {
  setup(`sign in ${user}`, async ({ page }) => {
    const me = page.waitForResponse((r) => r.url() === `${API_URL}/api/v1/me` && r.request().method() === 'GET');
    await page.goto('/');
    await signInOnKeycloak(page, user);
    await expectSignedIn(page, user);
    await me;
    await page.context().storageState({ path: storageStatePath(user) });
  });
}
