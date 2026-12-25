import { expect, test } from '@playwright/test';
import { expectSignedIn } from './support/app';
import { API_URL, PARTBOOK_URL, storageStatePath } from './support/env';

const NEXT = '0123456789abcdef0123456789abcdef01234567';

// Flow 5: a new deployment shows the reload prompt. The tab loads while /version.json names another commit, which is
// the deployment from the tab's point of view.
test('a new version.json shows the reload prompt, and reloading removes it', async ({ browser }) => {
  const context = await browser.newContext({ storageState: storageStatePath('peter') });
  const page = await context.newPage();

  await page.goto('/parts');
  await expectSignedIn(page, 'peter');
  await expect(page.getByTestId('app-outdated-banner')).toHaveCount(0);

  // The next load of the app checks version.json on start; it now names a newer build.
  await page.route('**/version.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ commit: NEXT, builtAt: '2099-01-01T00:00:00.000Z' }) }),
  );
  await page.goto('/companies');
  await expectSignedIn(page, 'peter');
  const banner = page.getByTestId('app-outdated-banner');
  await expect(banner).toContainText('The system has been updated');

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

// The footer lists this build and partbook's, read from partbook's X-App-Version / X-App-Commit response headers
// (display only). The browser exposes them only when partbook's CORS lists them in Access-Control-Expose-Headers.
test('the build details list partbook\'s build, read from its exposed response headers', async ({ browser }) => {
  const context = await browser.newContext({ storageState: storageStatePath('peter') });
  const page = await context.newPage();
  const exposed = page.waitForResponse((r) => r.url() === `${PARTBOOK_URL}/api/v1/me`);
  await page.goto('/parts');
  await expectSignedIn(page, 'peter');
  const headers = (await exposed).headers();
  // What the server sent, then what the page was allowed to read of it.
  expect(headers['x-app-commit'] ?? headers['x-app-version']).toBeTruthy();
  await page.getByRole('button', { name: 'Build details' }).first().click();
  const details = page.getByRole('dialog').or(page.getByRole('tooltip')).or(page.locator('[data-scope="popover"][data-part="content"]')).first();
  await expect(details).toContainText('partbook API');
  await expect(details).toContainText(headers['x-app-commit']!.slice(0, 7));
  await context.close();
});

test('the build details list procurement-hub\'s build too', async ({ browser }) => {
  const context = await browser.newContext({ storageState: storageStatePath('pat') });
  const page = await context.newPage();
  const exposed = page.waitForResponse((r) => r.url() === `${API_URL}/api/v1/me` && r.request().method() === 'GET');
  await page.goto('/');
  await expectSignedIn(page, 'pat');
  const headers = (await exposed).headers();
  await page.getByRole('button', { name: 'Build details' }).first().click();
  const details = page.getByRole('dialog').or(page.getByRole('tooltip')).or(page.locator('[data-scope="popover"][data-part="content"]')).first();
  await expect(details).toContainText('procurement-hub API');
  await expect(details).toContainText(headers['x-app-commit']!.slice(0, 7));
  await context.close();
});
