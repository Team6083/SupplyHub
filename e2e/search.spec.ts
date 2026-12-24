import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

// Flow 1: sign in, search parts by name and by a number parameter with a unit; the URL holds the filters.
test('searching parts by name and by a number parameter with a unit keeps the filters in the URL', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const create = (name: string, length: string) =>
    api('POST', '/parts', { name, categoryId: catalog.categoryId, parameters: [{ templateId: catalog.lengthTemplateId, value: length, unit: 'mm' }] });
  await create(`M3 x 6 ${id}`, '6');
  await create(`M3 x 12 ${id}`, '12');
  await create(`M5 x 25 ${id}`, '25');
  await seed.context.close();

  const { context, page } = await openAs(browser, 'peter', '/');
  // `/` goes to the part search.
  await expect(page).toHaveURL('/parts');
  await expect(page.getByRole('heading', { name: 'Parts', level: 1 })).toBeVisible();

  // By name: the text is debounced into the URL.
  await page.getByPlaceholder('Search names, or a complete MPN or SKU').fill(`M3 x`);
  await expect(page).toHaveURL(/[?&]q=M3\+x(&|$)/);
  await page.getByPlaceholder('Search names, or a complete MPN or SKU').fill(`${id}`);
  await expect(page.getByRole('link', { name: `M3 x 6 ${id}` })).toBeVisible();
  await expect(page.getByRole('link', { name: `M3 x 12 ${id}` })).toBeVisible();
  await expect(page.getByRole('link', { name: `M5 x 25 ${id}` })).toBeVisible();

  // By a number parameter: choose the category in the tree, then a minimum with a unit (1/2 in is 12.7 mm).
  await page.getByRole('navigation', { name: 'Categories' }).getByRole('link', { name: catalog.categoryName }).click();
  await expect(page).toHaveURL(new RegExp(`categoryId=${catalog.categoryId}`));
  await page.getByRole('button', { name: /Filter/ }).click();
  await page.getByLabel(`Length ${id} at least`).fill('1/2 in');
  await expect(page).toHaveURL(new RegExp(`categoryId=${catalog.categoryId}`));
  await expect(page).toHaveURL(new RegExp(`param\\.${catalog.lengthTemplateId}\\.min=1%2F2\\+in`));
  await expect(page.getByRole('link', { name: `M5 x 25 ${id}` })).toBeVisible();
  await expect(page.getByRole('link', { name: `M3 x 12 ${id}` })).toHaveCount(0);
  await expect(page.getByRole('link', { name: `M3 x 6 ${id}` })).toHaveCount(0);

  // The filtered search is shareable: a fresh load of the same URL shows the same result.
  const url = page.url();
  await page.keyboard.press('Escape');
  await page.goto(url);
  await expect(page.getByRole('link', { name: `M5 x 25 ${id}` })).toBeVisible();
  await expect(page.getByRole('link', { name: `M3 x 12 ${id}` })).toHaveCount(0);

  // A range.
  await page.getByRole('button', { name: /Filter/ }).click();
  await page.getByLabel(`Length ${id} at least`).fill('10 mm');
  await page.getByLabel(`Length ${id} at most`).fill('20 mm');
  await expect(page.getByRole('link', { name: `M3 x 12 ${id}` })).toBeVisible();
  await expect(page.getByRole('link', { name: `M5 x 25 ${id}` })).toHaveCount(0);

  // Each applied filter is a chip; removing one keeps the others.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: `Remove filter: Length ${id} ≤ 20 mm` }).click();
  await expect(page.getByRole('link', { name: `M5 x 25 ${id}` })).toBeVisible();
  await expect(page.getByText(`Length ${id} ≥ 10 mm`)).toBeVisible();
  await context.close();
});

// A list longer than a page has one pager under the table (previous and next only); the page is in the URL.
test('a long part list has a pager, and the page is in the URL', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  for (let i = 0; i < 27; i++) await api('POST', '/parts', { name: `Pager ${id} ${String(i).padStart(2, '0')}`, categoryId: catalog.categoryId });
  await seed.context.close();

  const { context, page } = await openAs(browser, 'peter', '/parts');
  await page.getByPlaceholder('Search names, or a complete MPN or SKU').fill(`Pager ${id}`);
  await expect(page.getByRole('link', { name: `Pager ${id} 00` })).toBeVisible();
  await expect(page.getByRole('link', { name: `Pager ${id} 26` })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/[?&]cursor=/);
  await expect(page.getByRole('link', { name: `Pager ${id} 26` })).toBeVisible();
  await expect(page.getByRole('link', { name: `Pager ${id} 00` })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

  // A shared link opens that page; Previous goes back to the first one.
  await page.reload();
  await expect(page.getByRole('link', { name: `Pager ${id} 26` })).toBeVisible();
  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(page.getByRole('link', { name: `Pager ${id} 00` })).toBeVisible();
  await expect(page).not.toHaveURL(/cursor=/);
  await context.close();
});
