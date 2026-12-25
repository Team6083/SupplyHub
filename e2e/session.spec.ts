import { expect, test } from '@playwright/test';
import { expectSignedIn, openAs } from './support/app';

const SIGN_IN = /\/protocol\/openid-connect\/auth\?/;

// Tokens are kept per tab: a reload does not go through the identity provider, and a copied tab signs in itself.
test('a reload keeps the session, and a tab opened with a copy of it gets its own', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'maya', '/parts');
  let signIns = 0;
  context.on('request', (r) => { if (SIGN_IN.test(r.url())) signIns += 1; });

  for (let i = 0; i < 3; i += 1) {
    await page.reload();
    await expectSignedIn(page, 'maya');
  }
  expect(signIns).toBe(0);

  // window.open copies sessionStorage, tokens included.
  const [copy] = await Promise.all([context.waitForEvent('page'), page.evaluate(() => { window.open('/companies', '_blank'); })]);
  await expectSignedIn(copy, 'maya');
  expect(signIns).toBe(1);
  const refreshToken = () => Object.entries(sessionStorage).filter(([k]) => k.startsWith('oidc.user:')).map(([, v]) => (JSON.parse(v as string) as { refresh_token: string }).refresh_token);
  const [first, second] = [await page.evaluate(refreshToken), await copy.evaluate(refreshToken)];
  expect(first).toHaveLength(1);
  expect(second).toHaveLength(1);
  expect(second).not.toEqual(first);
  await context.close();
});
