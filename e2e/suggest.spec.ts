import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { PARTBOOK_URL } from './support/env';
import { applySource, serveSourceFile, SOURCE_PART_FILE, SOURCE_PART_NAME, SOURCE_PART_PATH } from './support/source';

test('a change to a managed part is suggested as a patch of its file, and nothing is written', async ({ browser, request }) => {
  const id = await applySource(request);
  const { context, page } = await openAs(browser, 'maya');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await serveSourceFile(context);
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

  const repo = mkdtempSync(join(tmpdir(), 'suggest-'));
  try {
    mkdirSync(join(repo, 'parts/brackets'), { recursive: true });
    writeFileSync(join(repo, SOURCE_PART_PATH), SOURCE_PART_FILE);
    writeFileSync(join(repo, file.suggestedFilename()), patch);
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['apply', '--', file.suggestedFilename()], { cwd: repo });
    expect(readFileSync(join(repo, SOURCE_PART_PATH), 'utf8')).toBe(expected);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }

  await dialog.getByRole('button', { name: 'Copy patch' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(patch);
  await dialog.getByRole('button', { name: '1. Copy new content' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
  await expect(dialog.getByRole('link', { name: /Open GitHub/ })).toHaveAttribute('href', 'https://github.com/example-org/parts/edit/main/parts/brackets/L%20bracket%20M3.yaml');
  expect(writes).toEqual([]);
  await context.close();
});
