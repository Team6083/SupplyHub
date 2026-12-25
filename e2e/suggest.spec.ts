import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openAs } from './support/app';
import { PARTBOOK_URL } from './support/env';
import {
  applySource, serveSourceFiles, SOURCE_COMPANY_FILE, SOURCE_COMPANY_NAME, SOURCE_COMPANY_PATH, SOURCE_PART_FILE, SOURCE_PART_NAME, SOURCE_PART_PATH,
} from './support/source';

/** The file after `git apply` of the patch in a new repository. */
function applied(path: string, content: string, patch: string): string {
  const repo = mkdtempSync(join(tmpdir(), 'suggest-'));
  try {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
    writeFileSync(join(repo, 'change.patch'), patch);
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['apply', '--', 'change.patch'], { cwd: repo });
    return readFileSync(join(repo, path), 'utf8');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

/** Downloads the patch of the reviewed change. */
async function downloadPatch(page: Page, dialog: Locator, name: string): Promise<string> {
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download patch' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(name);
  return readFileSync(await file.path(), 'utf8');
}

test('a change to a managed part is suggested as a patch of its file, and nothing is written', async ({ browser, request }) => {
  const { partId: id } = await applySource(request);
  const { context, page } = await openAs(browser, 'maya');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await serveSourceFiles(context);
  const writes: string[] = [];
  page.on('request', (r) => { if (r.url().startsWith(PARTBOOK_URL) && !['GET', 'OPTIONS', 'HEAD'].includes(r.method())) writes.push(`${r.method()} ${r.url()}`); });

  await page.goto(`/parts/${id}`);
  await expect(page.getByRole('heading', { name: SOURCE_PART_NAME, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Suggest a change' }).click();
  const dialog = page.getByRole('dialog', { name: 'Suggest a change' });
  await expect(dialog.getByLabel('Name')).toHaveValue(SOURCE_PART_NAME);
  await expect(dialog.getByText('not live yet')).toHaveCount(0);
  await dialog.getByLabel('Width', { exact: true }).fill('25');
  await dialog.getByRole('button', { name: 'Review change' }).click();
  await expect(dialog.getByRole('region', { name: 'Changes to the file' })).toContainText('+    value: 25');

  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download patch' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('l-bracket-m3.patch');
  const patch = readFileSync(await file.path(), 'utf8');
  const expected = SOURCE_PART_FILE.replace('value: 20', 'value: 25');

  expect(applied(SOURCE_PART_PATH, SOURCE_PART_FILE, patch)).toBe(expected);

  await dialog.getByRole('button', { name: 'Copy patch' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(patch);
  await dialog.getByRole('button', { name: '1. Copy new content' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
  await expect(dialog.getByRole('link', { name: /Open GitHub/ })).toHaveAttribute('href', 'https://github.com/example-org/parts/edit/main/parts/brackets/L%20bracket%20M3.yaml');
  expect(writes).toEqual([]);
  await context.close();
});

test('changes to a managed company and supplier part are suggested as patches, and nothing is written', async ({ browser, request }) => {
  const { partId, companyId } = await applySource(request);
  const { context, page } = await openAs(browser, 'maya');
  await serveSourceFiles(context);
  const writes: string[] = [];
  page.on('request', (r) => { if (r.url().startsWith(PARTBOOK_URL) && !['GET', 'OPTIONS', 'HEAD'].includes(r.method())) writes.push(`${r.method()} ${r.url()}`); });
  const dialog = page.getByRole('dialog', { name: 'Suggest a change' });
  const review = () => dialog.getByRole('button', { name: 'Review change' }).click();

  await page.goto(`/companies/${companyId}`);
  await expect(page.getByRole('heading', { name: SOURCE_COMPANY_NAME, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Suggest a change' }).click();
  await expect(dialog.getByLabel('Name')).toHaveValue(SOURCE_COMPANY_NAME);
  await expect(dialog.getByText('not live yet')).toHaveCount(0);
  await dialog.getByLabel('Website').fill('https://shop.example.org');
  await review();
  const company = await downloadPatch(page, dialog, 'sample-works.patch');
  expect(applied(SOURCE_COMPANY_PATH, SOURCE_COMPANY_FILE, company)).toBe(SOURCE_COMPANY_FILE.replace('https://works.example.org', 'https://shop.example.org'));

  await page.goto(`/parts/${partId}`);
  await page.getByRole('region', { name: 'Supplier parts' }).getByRole('button', { name: /actions|more/i }).first().click();
  await page.getByRole('menuitem', { name: 'Suggest a change' }).click();
  await expect(dialog.getByLabel('SKU')).toHaveValue('SW-SHOP-M3');
  await expect(dialog.getByText('not live yet')).toHaveCount(0);
  await dialog.getByLabel('Pack quantity').fill('25');
  await review();
  const row = await downloadPatch(page, dialog, 'l-bracket-m3-shop.patch');
  expect(applied(SOURCE_PART_PATH, SOURCE_PART_FILE, row)).toBe(SOURCE_PART_FILE.replace('packQuantity: 10', 'packQuantity: 25'));
  expect(writes).toEqual([]);
  await context.close();
});

test('a barcode suggested for a supplier part is written in quotes', async ({ browser, request }) => {
  const { partId } = await applySource(request);
  const { context, page } = await openAs(browser, 'maya');
  await serveSourceFiles(context);

  await page.goto(`/parts/${partId}`);
  await page.getByRole('region', { name: 'Supplier parts' }).getByRole('button', { name: /actions|more/i }).first().click();
  await page.getByRole('menuitem', { name: 'Suggest a change' }).click();
  const dialog = page.getByRole('dialog', { name: 'Suggest a change' });
  await dialog.getByLabel('Barcode (UPC or EAN)').fill('012345678905');
  await dialog.getByRole('button', { name: 'Review change' }).click();
  const patch = await downloadPatch(page, dialog, 'l-bracket-m3-shop.patch');
  expect(applied(SOURCE_PART_PATH, SOURCE_PART_FILE, patch))
    .toBe(SOURCE_PART_FILE.replace('    packQuantity: 10\n', '    gtin: "012345678905"\n    packQuantity: 10\n'));
  await context.close();
});
