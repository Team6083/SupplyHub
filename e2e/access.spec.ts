import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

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
