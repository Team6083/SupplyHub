import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

// Variants are counted in their template part's row; the count leads to the list of them.
test('variants are listed under their template part, and one by one when asked', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const template = (await api<{ id: string }>('POST', '/parts', {
    name: `Standoff ${id}`, categoryId: catalog.categoryId, isTemplate: true, variantParameters: [catalog.lengthTemplateId],
  })).body;
  for (const length of ['6', '12', '25']) {
    await api('POST', '/parts', {
      name: `Standoff ${id} x ${length}`, categoryId: catalog.categoryId, variantOfId: template.id,
      parameters: [{ templateId: catalog.lengthTemplateId, value: length, unit: 'mm' }],
    });
  }
  await seed.context.close();

  const { context, page } = await openAs(browser, 'peter', `/parts?categoryId=${catalog.categoryId}`);
  const templateLink = page.getByRole('link', { name: `Standoff ${id}`, exact: true });
  const variant = (length: number) => page.getByRole('link', { name: `Standoff ${id} x ${length}`, exact: true });
  await expect(templateLink).toBeVisible();
  await expect(page.getByRole('link', { name: '3 variants' })).toBeVisible();
  await expect(variant(6)).toHaveCount(0);

  // Only one variant has this length; the template part, which has none, stands for it.
  await page.getByRole('button', { name: /Filter/ }).click();
  await page.getByLabel(`Length ${id} (mm)`).fill('12 mm');
  const match = page.getByRole('link', { name: '1 of 3 variants match' });
  await expect(match).toBeVisible();
  await expect(templateLink).toBeVisible();
  await page.keyboard.press('Escape');
  // The closing panel gives the focus back a moment later: it must not take it from the link below.
  await expect(page.getByRole('button', { name: /Filter/ })).toBeFocused();
  const grouped = page.url();

  // By keyboard: the link opens the variants, not the template part's page.
  await match.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`variantOf=${template.id}`));
  await expect(variant(12)).toBeVisible();
  await expect(variant(6)).toHaveCount(0);
  await expect(variant(25)).toHaveCount(0);
  await expect(templateLink).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Remove filter: Variants of Standoff ${id}` })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(grouped);
  await expect(match).toBeVisible();

  // A click on the link does the same, and removing the chip goes back to the grouped list with the filter.
  await match.click();
  await page.getByRole('button', { name: `Remove filter: Variants of Standoff ${id}` }).click();
  await expect(page).toHaveURL(grouped);
  await expect(match).toBeVisible();

  // Separate rows.
  await page.getByRole('button', { name: `Remove filter: Length ${id}: 12 mm` }).click();
  await expect(page.getByRole('link', { name: '3 variants' })).toBeVisible();
  await page.getByRole('button', { name: /Filter/ }).click();
  await page.getByText('List each variant separately').click();
  await expect(page).toHaveURL(/variants=separate/);
  await page.keyboard.press('Escape');
  for (const length of [6, 12, 25]) await expect(variant(length)).toBeVisible();
  await expect(page.getByRole('link', { name: '3 variants' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove filter: List each variant separately' }).click();
  await expect(variant(6)).toHaveCount(0);
  await expect(page.getByRole('link', { name: '3 variants' })).toBeVisible();
  await context.close();
});
