import { expect, test, type Page } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { API_URL, runId, storageStatePath } from './support/env';

/** The header's navigation entries, in order. */
const navLinks = (page: Page) => page.getByRole('banner').getByRole('navigation').getByRole('link');

// Flow 4: a plain user sees no write actions; a user with no catalog role sees the no-access page.
test('a plain user sees no write actions', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const part = (await api<{ id: string }>('POST', '/parts', { name: `Nut ${id}`, categoryId: catalog.categoryId })).body;
  await seed.context.close();

  const { context, page } = await openAs(browser, 'peter', '/parts');
  await expect(page.getByRole('heading', { name: 'Parts', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New part' })).toHaveCount(0);

  await page.goto(`/parts/${part.id}`);
  await expect(page.getByRole('heading', { name: `Nut ${id}`, level: 1 })).toBeVisible();
  for (const name of ['Edit', 'Deactivate', 'More actions', 'Add manufacturer part', 'Add supplier part']) {
    await expect(page.getByRole('button', { name })).toHaveCount(0);
  }

  await page.goto('/companies');
  await expect(page.getByRole('heading', { name: 'Companies', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add company' })).toHaveCount(0);

  // The create URLs are for maintainers; the server decides anyway.
  await page.goto('/parts/new');
  await expect(page.getByRole('heading', { name: 'Maintainers only' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/companies/new');
  await expect(page.getByRole('heading', { name: 'Maintainers only' })).toBeVisible();
  await context.close();
});

test('a user with no catalog role sees the no-access page where the primary data is denied, while the rest of the app loads', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'nora', '/parts');
  await expect(page.getByRole('heading', { name: 'No access to the part catalog' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New part' })).toHaveCount(0);

  // Another page of the section says the same, and an unknown page is still the app's own not-found page.
  await page.goto('/companies');
  await expect(page.getByRole('heading', { name: 'No access to the part catalog' })).toBeVisible();
  await page.goto('/nothing-here');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await context.close();
});

test('a user with only catalog access has no purchasing pages, and nothing but /me is asked of purchasing', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'peter', '/parts');
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith(API_URL) && r.method() !== 'OPTIONS') asked.push(new URL(r.url()).pathname);
  });
  await page.goto('/');
  await expect(page).toHaveURL('/parts');
  await expect(navLinks(page)).toHaveText(['Parts', 'Companies']);
  for (const path of ['/batches', '/receiving', '/deliveries/new', '/admin/reference-rates']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'No access to purchasing' })).toBeVisible();
  }
  expect(asked.filter((p) => p !== '/api/v1/me')).toEqual([]);
  await context.close();
});

test('a user with only purchasing access has the home page and purchasing, and no catalog pages', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'alice');
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await expect(navLinks(page)).toHaveText(['Purchasing']);
  await page.goto('/parts');
  await expect(page.getByRole('heading', { name: 'No access to the part catalog' })).toBeVisible();
  await page.goto('/batches');
  await expect(page.getByRole('heading', { name: 'Purchasing', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveText(['Batches', 'Vendor orders']);
  await context.close();
});

test('a purchaser who also uses the catalog has three flat navigation entries', async ({ browser }) => {
  const { context, page } = await openAs(browser, 'pat');
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await expect(navLinks(page)).toHaveText(['Parts', 'Companies', 'Purchasing']);
  await navLinks(page).getByText('Purchasing').click();
  await expect(page.getByRole('tab')).toHaveText(['Batches', 'To purchase', 'Vendor orders', 'Receiving']);
  await context.close();
});

test('a user without a purchasing role keeps the app, gets no user record there and can sign out', async ({ browser }) => {
  const context = await browser.newContext({ storageState: storageStatePath('nora') });
  const page = await context.newPage();
  const me = page.waitForResponse((r) => r.url() === `${API_URL}/api/v1/me` && r.request().method() === 'GET');
  await page.goto('/batches');
  const res = await me;
  expect(res.status()).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: 'missing_role' } });

  await expect(page.getByRole('heading', { name: 'No access to purchasing' })).toBeVisible();
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Purchasing', level: 1, exact: true })).toHaveCount(0);

  // A system admin cannot find her in the user search.
  const admin = await openAs(browser, 'sysadmin');
  await admin.page.getByRole('button', { name: 'Create team' }).click();
  const search = admin.page.getByRole('combobox', { name: 'First team admin' });
  for (const text of ['Nora', 'Norole']) {
    await search.fill(text);
    await expect(admin.page.getByText('No users found. Users appear here after their first login.')).toBeVisible();
  }
  await admin.context.close();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Username or email')).toBeVisible();
  await context.close();
});
