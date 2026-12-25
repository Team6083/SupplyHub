import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { addItem, expectBatchStatus, itemRow } from './support/batch';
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
  await page.getByRole('row').filter({ hasText: `Rivet ${id}` }).getByRole('button', { name: '+1 more: Manufacturer parts' }).tap();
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

test('a supplier part on a part page links to its product page on a phone', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const bolt = (await api<{ id: string }>('POST', '/parts', { name: `Bolt ${id}`, categoryId: catalog.categoryId })).body;
  const shop = (await api<{ id: string }>('POST', '/companies', { name: `Bolt Shop ${id}`, isSupplier: true })).body;
  const url = `https://shop.example.org/products/bolt-${id}?variant=44497393713324`;
  await api('POST', `/parts/${bolt.id}/supplier-parts`, { companyId: shop.id, sku: `BS-${id}`, url });
  await seed.context.close();

  const { context, page } = await openAs(browser, 'peter', `/parts/${bolt.id}`);
  const link = page.getByRole('region', { name: 'Supplier parts' }).getByRole('link', { name: 'shop.example.org: Open in a new tab' });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', url);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});

// Purchasing on a phone: the team from the home page, the menu, a batch's buttons as one menu, full-screen dialogs,
// and no horizontal page scrolling on the busiest page.
test('a team admin creates a draft batch and adds an item on a phone', async ({ browser }) => {
  const id = runId();
  const slug = `e2e-m-${id}`;
  const teamName = `Mobile team ${id}`;

  const admin = await openAs(browser, 'sysadmin');
  await admin.page.getByRole('button', { name: 'Create team' }).click();
  const create = admin.page.getByRole('dialog', { name: 'Create team' });
  await create.getByLabel('Slug').fill(slug);
  await create.getByLabel('Name').fill(teamName);
  await create.getByRole('combobox', { name: 'First team admin' }).fill('Tara');
  await create.getByRole('option', { name: 'Tara Teamadmin (tara@example.org)' }).click();
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(admin.page.getByRole('heading', { name: teamName })).toBeVisible();
  await admin.context.close();

  const { context, page } = await openAs(browser, 'tara');
  // Teams are listed on the home page; the menu drawer holds the app's pages.
  await page.getByRole('link', { name: teamName }).click();
  await expect(page).toHaveURL(`/teams/${slug}`);

  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Purchasing' }).click();
  await expect(page.getByRole('tab', { name: 'Batches', selected: true })).toBeVisible();
  // The section's tabs scroll by themselves; the page does not.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'New batch' }).click();
  const dialog = page.getByRole('dialog', { name: 'New batch' });
  await dialog.getByLabel('Team').selectOption({ label: teamName });
  await dialog.getByLabel('Title').fill(`Phone batch ${id}`);
  await dialog.getByRole('button', { name: 'Create draft' }).click();
  await expectBatchStatus(page, 'Draft');

  // A draft takes no items until it is opened; proposing would. Open it with assignments set.
  // On a phone the batch's buttons are one menu.
  await page.getByRole('button', { name: 'Batch actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit batch' });
  for (const group of ['Approvers']) {
    await edit.getByRole('group', { name: group }).getByText('Tara Teamadmin').click();
  }
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await page.getByRole('button', { name: 'Batch actions' }).click();
  await page.getByRole('menuitem', { name: 'Open for items' }).click();
  const open = page.getByRole('dialog', { name: 'Open for items' });
  await open.getByLabel('Deadline').fill('2099-01-01T12:00');
  await open.getByRole('button', { name: 'Open for items' }).click();
  await expectBatchStatus(page, 'Collecting');

  await addItem(page, { name: `Phone item ${id}`, quantity: '1', unitPrice: '9.99', purpose: 'Field test' });
  await expect(itemRow(page, `Phone item ${id}`)).toContainText('Tara Teamadmin');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await context.close();
});
