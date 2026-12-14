import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

// Flow 3: two sessions edit the same part. The second save shows the conflict with its input kept and Save off until
// Load latest has replaced the input.
test('a conflicting save keeps the input, locks Save, and Load latest replaces it', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const api = partbookAs(request, seed.token);
  const catalog = await seedCatalog(api, id);
  const part = (await api<{ id: string }>('POST', '/parts', { name: `Washer ${id}`, categoryId: catalog.categoryId })).body;
  await seed.context.close();

  const first = await openAs(browser, 'maya', `/parts/${part.id}`);
  const second = await openAs(browser, 'maya', `/parts/${part.id}`);
  for (const { page } of [first, second]) await page.getByRole('button', { name: 'Edit', exact: true }).click();

  // The first session saves.
  await first.page.getByLabel('Name').fill(`Washer A ${id}`);
  await first.page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(first.page.getByRole('heading', { name: `Washer A ${id}`, level: 1 })).toBeVisible();

  // The second still has the old version: its save conflicts, and what was typed stays in the form.
  await second.page.getByLabel('Name').fill(`Washer B ${id}`);
  await second.page.getByRole('button', { name: 'Save' }).click();
  const alert = second.page.getByRole('dialog').getByRole('alert');
  await expect(alert).toContainText('This was changed by someone else.');
  await expect(second.page.getByLabel('Name')).toHaveValue(`Washer B ${id}`);

  // Nothing was resent on its own, and Save stays off even after the page has refetched the part in the background:
  // a second Save must never overwrite the other change with the refreshed version.
  const save = second.page.getByRole('button', { name: 'Save' });
  await expect(save).toBeDisabled();
  await second.page.waitForTimeout(1000);
  await expect(save).toBeDisabled();
  await expect(second.page.getByLabel('Name')).toHaveValue(`Washer B ${id}`);

  // Load latest replaces the input with the saved data and turns Save back on.
  await alert.getByRole('button', { name: 'Load latest' }).click();
  await expect(second.page.getByLabel('Name')).toHaveValue(`Washer A ${id}`);
  await expect(alert).toHaveCount(0);
  await expect(save).toBeEnabled();

  // Saving again from the latest data works.
  await second.page.getByLabel('Name').fill(`Washer C ${id}`);
  await second.page.getByRole('button', { name: 'Save' }).click();
  await expect(second.page.getByRole('heading', { name: `Washer C ${id}`, level: 1 })).toBeVisible();
  await first.context.close();
  await second.context.close();
});
