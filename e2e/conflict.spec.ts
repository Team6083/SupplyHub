import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

// Flow 3: two sessions edit the same part. The second save shows the conflict with its input kept; Load latest replaces it.
test('a conflicting save keeps the input and Load latest replaces it', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const part = (await api<{ id: string }>('POST', '/parts', { name: `Washer ${id}`, categoryId: catalog.categoryId })).body;
  await seed.context.close();

  const first = await openAs(browser, 'maya', `/parts/${part.id}`);
  const second = await openAs(browser, 'maya', `/parts/${part.id}`);
  for (const { page } of [first, second]) await page.getByRole('button', { name: 'Edit' }).click();

  // The first session saves.
  await first.page.getByLabel('Name').fill(`Washer A ${id}`);
  await first.page.getByRole('button', { name: 'Save' }).click();
  await expect(first.page.getByRole('heading', { name: `Washer A ${id}`, level: 1 })).toBeVisible();

  // The second still has the old version: its save conflicts, and what was typed stays in the form.
  await second.page.getByLabel('Name').fill(`Washer B ${id}`);
  await second.page.getByRole('button', { name: 'Save' }).click();
  const alert = second.page.getByRole('alert');
  await expect(alert).toContainText('This was changed by someone else.');
  await expect(second.page.getByLabel('Name')).toHaveValue(`Washer B ${id}`);

  // Nothing was resent on its own; Load latest replaces the input with the saved data.
  await alert.getByRole('button', { name: 'Load latest' }).click();
  await expect(second.page.getByLabel('Name')).toHaveValue(`Washer A ${id}`);
  await expect(second.page.getByRole('alert')).toHaveCount(0);

  // Saving again from the latest data works.
  await second.page.getByLabel('Name').fill(`Washer C ${id}`);
  await second.page.getByRole('button', { name: 'Save' }).click();
  await expect(second.page.getByRole('heading', { name: `Washer C ${id}`, level: 1 })).toBeVisible();
  await first.context.close();
  await second.context.close();
});
