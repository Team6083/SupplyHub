import { expect, test } from '@playwright/test';
import { expectSignedIn } from './support/app';
import { runId, storageStatePath } from './support/env';
import { serveScanTally, type StubJob } from './support/scantally';

// A receiver fills a new delivery from a finished count: SKU lines (one SKU at two locations), two barcodes without a
// SKU that share a line and a quantity that cannot be received. Picking the same count again warns that it was registered already.
test('a new delivery is filled from scan results, and the same results warn the second time', async ({ browser }) => {
  const id = runId();
  const sku = `SC-${id}`;
  const plainSku = `SC2-${id}`;
  const barcode = `490${Date.now()}`;
  const barcode2 = `491${Date.now()}`;
  const job: StubJob = {
    id: `job-${id}`, name: `Parcel count ${id}`, closedDaysAgo: 1,
    lines: [
      { lineType: 'sku', sku, displayName: `Bearing ${id}`, location: 'A-1', barcode: `${id}1`, quantity: 3 },
      { lineType: 'sku', sku, displayName: `Bearing ${id}`, location: 'B-2', barcode: `${id}1`, quantity: 2 },
      { lineType: 'sku', sku: plainSku, location: 'A-1', barcode: `${id}2`, quantity: 4 },
      { lineType: 'unknown', unknownReason: 'conversion_empty', barcode, location: 'A-1', quantity: 1, moreBarcodes: [{ barcode: barcode2, quantity: 2 }] },
      { lineType: 'sku', sku: `ZERO-${id}`, displayName: `Wire ${id}`, location: 'A-1', barcode: `${id}3`, quantity: 0 },
    ],
  };
  const older: StubJob = { id: `old-${id}`, name: `Shelf count ${id}`, closedDaysAgo: 20, lines: [] };

  const context = await browser.newContext({ storageState: storageStatePath('rita') });
  const stub = await serveScanTally(context, [job, older]);
  const page = await context.newPage();
  await page.goto('/deliveries/new');
  await expectSignedIn(page, 'rita');

  const openButton = page.getByRole('button', { name: 'Fill from scan results' });
  await openButton.click();
  const dialog = page.getByRole('dialog', { name: 'Fill from scan results' });
  // Newest finished first, across both pages of the list.
  const counts = dialog.getByRole('button', { name: /count/ });
  await expect(counts).toHaveCount(2);
  await expect(counts.first()).toContainText(job.name);
  await dialog.getByLabel('Search by name').fill('Parcel');
  await expect(counts).toHaveCount(1);
  await counts.first().click();

  await expect(dialog.getByText(barcode)).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: new RegExp(barcode) })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: new RegExp(barcode2) })).toBeChecked();
  await expect(dialog.getByText(`ZERO-${id}: 0`)).toBeVisible();
  await dialog.getByRole('button', { name: 'Add to the form' }).click();
  await expect(dialog).toBeHidden();

  // The blank first line made way: four lines, one for each barcode without a SKU, the locations of one SKU added up.
  const line = (n: number) => page.getByRole('region', { name: `Line ${n}` });
  await expect(line(1).getByLabel('SKU')).toHaveValue(sku);
  await expect(line(1).getByLabel('Name', { exact: true })).toHaveValue(`Bearing ${id}`);
  await expect(line(1).getByLabel('Good quantity')).toHaveValue('5');
  await expect(line(2).getByLabel('SKU')).toHaveValue(plainSku);
  await expect(line(2).getByLabel('Name', { exact: true })).toHaveValue('');
  await expect(line(2).getByLabel('Good quantity')).toHaveValue('4');
  await expect(line(3).getByLabel('SKU')).toHaveValue('');
  await expect(line(3).getByLabel('Name', { exact: true })).toHaveValue(barcode);
  await expect(line(3).getByLabel('Good quantity')).toHaveValue('1');
  await expect(line(4).getByLabel('Name', { exact: true })).toHaveValue(barcode2);
  await expect(line(4).getByLabel('Good quantity')).toHaveValue('2');
  await expect(line(5)).toHaveCount(0);
  await expect(page.getByLabel('Note')).toHaveValue(`Scan results: ${job.name} (${job.id})`);

  // The list was asked for finished counts only, and every request carried the shared token.
  const lists = stub.requests.filter((r) => r.path.startsWith('/api/v1/jobs?') && r.path.includes('status='));
  expect(lists.length).toBeGreaterThan(0);
  expect(lists.every((r) => r.path.includes('status=closed') && r.path.includes('updatedSince='))).toBe(true);
  expect(stub.requests.every((r) => r.authorized)).toBe(true);

  await page.getByRole('button', { name: 'Save box' }).click();
  await expect(page).toHaveURL(/\/deliveries\/(?!new)[^/]+$/);
  const deliveryPath = new URL(page.url()).pathname;
  const heading = page.getByRole('heading', { level: 1, name: /^DL-\d+/ });
  const delivery = (await heading.textContent())!.match(/DL-\d+/)![0];

  await page.goto('/deliveries/new');
  await expectSignedIn(page, 'rita');
  await openButton.click();
  await dialog.getByRole('button', { name: new RegExp(job.name) }).click();
  await expect(dialog.getByText('Already registered from these scan results:')).toBeVisible();
  await expect(dialog.getByRole('link', { name: delivery })).toHaveAttribute('href', deliveryPath);
  // A warning only: the lines can still be added.
  await expect(dialog.getByRole('button', { name: 'Add to the form' })).toBeEnabled();
  await context.close();
});
