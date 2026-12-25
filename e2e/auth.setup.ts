import { test as setup } from '@playwright/test';
import { signInOnKeycloak, expectSignedIn } from './support/app';
import { SIGNED_IN_USERS, storageStatePath } from './support/env';

// Signs each user in once through the real Keycloak login form and stores their Keycloak SSO cookie for the other
// tests. Tokens are not carried over: the SPA keeps them in sessionStorage, which storageState does not save.
for (const user of SIGNED_IN_USERS) {
  setup(`sign in ${user}`, async ({ page }) => {
    await page.goto('/');
    await signInOnKeycloak(page, user);
    await expectSignedIn(page, user);
    await page.context().storageState({ path: storageStatePath(user) });
  });
}
