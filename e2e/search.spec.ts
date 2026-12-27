import { expect, test } from '@playwright/test';
import { expectSignedIn, openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId, storageStatePath } from './support/env';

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
  await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(`M3 x`);
  await expect(page).toHaveURL(/[?&]q=M3\+x(&|$)/);
  await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(`${id}`);
  await expect(page.getByRole('link', { name: `M3 x 6 ${id}` })).toBeVisible();
  await expect(page.getByRole('link', { name: `M3 x 12 ${id}` })).toBeVisible();
  await expect(page.getByRole('link', { name: `M5 x 25 ${id}` })).toBeVisible();

  // By a number parameter: choose the category in the tree, then a minimum with a unit (1/2 in is 12.7 mm).
  await page.getByRole('navigation', { name: 'Categories', exact: true }).getByRole('link', { name: catalog.categoryName }).click();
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
  await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(`Pager ${id}`);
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

// The category tree can be taken off the page, to a rail that opens on hover; this browser remembers it.
test('the unpinned category sidebar stays unpinned after a reload, opens over the results, and pins again', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const catalog = await seedCatalog(partbookAs(request, seed.token), id);
  await seed.context.close();

  const { context, page } = await openAs(browser, 'peter', '/parts');
  const tree = page.getByRole('navigation', { name: 'Categories', exact: true });
  const rail = page.getByRole('button', { name: 'Categories', exact: true });
  const unpin = page.getByRole('button', { name: 'Collapse category sidebar' });
  const pin = page.getByRole('button', { name: 'Pin category sidebar' });
  const search = page.getByPlaceholder('Search name, MPN, SKU or barcode');
  await expect(tree).toBeVisible();
  await expect(rail).toBeHidden();

  await unpin.click();
  await expect(rail).toBeFocused();
  await expect(tree).toBeHidden();

  await page.reload();
  await expect(rail).toBeVisible();
  await expect(tree).toBeHidden();
  const before = await search.boundingBox();

  // The blank margin left of the rail counts as near.
  const box = (await rail.boundingBox())!;
  await page.mouse.move(box.x / 2, box.y + 100);
  await expect(tree).toBeVisible();
  expect(await search.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // From the rail into the panel without closing on the way.
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await tree.getByRole('link', { name: catalog.categoryName }).hover();
  await page.waitForTimeout(500);
  await tree.getByRole('link', { name: catalog.categoryName }).click();
  await expect(page).toHaveURL(new RegExp(`categoryId=${catalog.categoryId}`));
  await expect(tree).toBeHidden();

  // The keyboard: opening, typing while the mouse is away, and Escape.
  await rail.press('Enter');
  await expect(rail).toHaveAttribute('aria-expanded', 'true');
  await tree.getByRole('searchbox').focus();
  await tree.hover();
  await page.mouse.move(1200, 600);
  await page.waitForTimeout(500);
  await expect(tree).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tree).toBeHidden();
  await expect(rail).toBeFocused();

  // Leaving closes it.
  await rail.hover();
  await expect(tree).toBeVisible();
  await page.mouse.move(1200, 600);
  await expect(tree).toBeHidden();

  // A mouse click on an expander does not hold it open.
  await rail.hover();
  await tree.getByRole('button').first().hover();
  await pin.click();
  await expect(tree).toBeVisible();
  await expect(unpin).toBeFocused();
  await expect(rail).toBeHidden();
  await context.close();
});

// A tablet as wide as a desktop has no hover: the rail's button opens and closes the panel.
test('the unpinned category sidebar works by touch', async ({ browser }) => {
  const context = await browser.newContext({ storageState: storageStatePath('peter'), hasTouch: true, isMobile: true, viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => window.localStorage.setItem('sh.categorySidebar', 'unpinned'));
  const page = await context.newPage();
  await page.goto('/parts');
  await expectSignedIn(page, 'peter');
  const tree = page.getByRole('navigation', { name: 'Categories', exact: true });
  const rail = page.getByRole('button', { name: 'Categories', exact: true });
  await rail.tap();
  await page.waitForTimeout(500);
  await expect(tree).toBeVisible();
  await rail.tap();
  await expect(tree).toBeHidden();
  await rail.tap();
  await page.getByRole('heading', { name: 'Parts', level: 1 }).tap();
  await expect(tree).toBeHidden();
  await context.close();
});
