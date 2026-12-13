import { expect, test } from '@playwright/test';
import { expectSignedIn } from './support/app';
import { storageStatePath } from './support/env';

const NEXT = '0123456789abcdef0123456789abcdef01234567';

// Flow 5: a new deployment shows the reload prompt. The tab was loaded from one build; /version.json now names
// another commit, which is the deployment from the tab's point of view.
test('a new version.json shows the reload prompt, and reloading removes it', async ({ browser }) => {
  const context = await browser.newContext({ storageState: storageStatePath('peter') });
  const page = await context.newPage();
  const seen: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/version.json')) seen.push(r.url());
  });

  await page.goto('/parts');
  await expectSignedIn(page, 'peter');
  await expect(page.getByTestId('app-outdated-banner')).toHaveCount(0);
  expect(seen.length).toBeGreaterThan(0);

  // The server now serves a different build. The check runs when the tab becomes visible again.
  await page.route('**/version.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ commit: NEXT, builtAt: '2099-01-01T00:00:00.000Z' }) }),
  );
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const banner = page.getByTestId('app-outdated-banner');
  await expect(banner).toContainText('SupplyHub has been updated');

  // Writes stay possible: the banner only asks for a reload. Reloading loads the (real) current build.
  await page.unroute('**/version.json');
  await banner.getByRole('button', { name: 'Reload' }).click();
  await expectSignedIn(page, 'peter');
  await expect(page.getByTestId('app-outdated-banner')).toHaveCount(0);
  await context.close();
});

test('version.json is served for revalidation on every load', async ({ request }) => {
  const res = await request.get('/version.json');
  expect(res.ok()).toBe(true);
  expect(res.headers()['cache-control']).toBe('no-cache');
  expect(await res.json()).toMatchObject({ commit: expect.stringMatching(/^[0-9a-f]{40}$/) });
});
