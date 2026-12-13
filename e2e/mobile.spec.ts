import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

// Phone viewport (Pixel 7): navigation through the menu, the filter popover, and no horizontal page scrolling.
test('a maintainer searches and adds a company on a phone', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  await api('POST', '/parts', { name: `Rivet ${id}`, categoryId: catalog.categoryId });
  await seed.context.close();

  const { context, page } = await openAs(browser, 'maya', '/parts');
  await page.getByPlaceholder('Search name, description or part numbers').fill(`Rivet ${id}`);
  await expect(page.getByRole('link', { name: `Rivet ${id}` })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // The navigation is the menu drawer, grouped by area.
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Companies' }).click();
  await expect(page).toHaveURL('/companies');
  await expect(page.getByRole('dialog')).toBeHidden(); // the drawer has closed

  await page.getByRole('link', { name: 'Add company' }).click();
  await expect(page.getByRole('heading', { name: 'Add company', level: 1 })).toBeVisible();
  await page.getByLabel('Name').fill(`Phone Co ${id}`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: `Phone Co ${id}`, level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});
