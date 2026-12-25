import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

// Phone viewport (Pixel 7): navigation through the menu, the category drawer, and no horizontal page scrolling.
test('a maintainer searches and adds a company on a phone', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const rivet = (await api<{ id: string }>('POST', '/parts', { name: `Rivet ${id}`, categoryId: catalog.categoryId })).body;
  const maker = (await api<{ id: string }>('POST', '/companies', { name: `Rivet Works ${id}`, isManufacturer: true })).body;
  for (const mpn of [`RV-A-${id}`, `RV-B-${id}`]) await api('POST', `/parts/${rivet.id}/manufacturer-parts`, { companyId: maker.id, mpn });
  await seed.context.close();

  const { context, page } = await openAs(browser, 'maya', '/parts');
  await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(`Rivet ${id}`);
  await expect(page.getByRole('link', { name: `Rivet ${id}` })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // A tap on "+1 more" lists every manufacturer part, without opening the part; a tap elsewhere closes it.
  await page.getByRole('button', { name: '+1 more: Manufacturer parts' }).tap();
  const makers = page.getByRole('dialog', { name: 'Manufacturer parts' });
  await expect(makers).toContainText(`RV-B-${id}`);
  await expect(page).toHaveURL(/\/parts\?q=/);
  await page.getByRole('heading', { name: 'Parts', level: 1 }).tap();
  await expect(makers).toBeHidden();

  // The category tree is a drawer, closed once a category is chosen.
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await page.getByRole('dialog', { name: 'Categories' }).getByRole('link', { name: catalog.categoryName }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`categoryId=${catalog.categoryId}`));
  await expect(page.getByRole('link', { name: `Rivet ${id}` })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // The navigation is the menu drawer.
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Companies' }).click();
  await expect(page).toHaveURL('/companies');
  await expect(page.getByRole('dialog')).toBeHidden(); // the drawer has closed

  await page.getByRole('link', { name: 'Add company' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add company' });
  await dialog.getByLabel('Name').fill(`Phone Co ${id}`);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: `Phone Co ${id}`, level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});

test('a tap on the variant count of a template part lists its variants', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const template = (await api<{ id: string }>('POST', '/parts', { name: `Spacer ${id}`, categoryId: catalog.categoryId, isTemplate: true })).body;
  for (const size of ['S', 'L']) await api('POST', '/parts', { name: `Spacer ${id} ${size}`, categoryId: catalog.categoryId, variantOfId: template.id });
  await seed.context.close();

  const { context, page } = await openAs(browser, 'peter', '/parts');
  await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(`Spacer ${id}`);
  const count = page.getByRole('link', { name: '2 variants' });
  await expect(count).toBeVisible();
  expect((await count.boundingBox())!.height).toBeGreaterThanOrEqual(32);
  await count.tap();
  await expect(page).toHaveURL(new RegExp(`variantOf=${template.id}`));
  await expect(page.getByRole('link', { name: `Spacer ${id} S` })).toBeVisible();
  await expect(page.getByRole('link', { name: `Spacer ${id} L` })).toBeVisible();
  await expect(page.getByRole('button', { name: `Remove filter: Variants of Spacer ${id}` })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});
