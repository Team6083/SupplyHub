import { expect, test } from '@playwright/test';
import { openAs } from './support/app';
import { openWithToken, partbookAs, seedCatalog } from './support/api';
import { runId } from './support/env';

// Flow 2: a maintainer creates a company and a part, sets a parameter value, adds a manufacturer part and a supplier part.
test('a maintainer creates a company and a part and links them', async ({ browser, playwright }) => {
  const id = runId();
  const request = await playwright.request.newContext();
  const seed = await openWithToken(browser, 'maya');
  const catalog = await seedCatalog(partbookAs(request, seed.token), id);
  await seed.context.close();

  const { context, page } = await openAs(browser, 'maya', '/companies');

  // A company: a page of its own, not a dialog. The currency is a free input, uppercased as typed.
  const company = `Acme ${id}`;
  await page.getByRole('link', { name: 'Add company' }).click();
  await expect(page.getByRole('heading', { name: 'Add company', level: 1 })).toBeVisible();
  await page.getByLabel('Name').fill(company);
  await page.getByLabel('Aliases').fill(`ACME-${id}\nAcme Fasteners ${id}`);
  await page.getByRole('checkbox', { name: 'Manufacturer' }).check({ force: true });
  const currency = page.getByRole('combobox', { name: /^Default currency/ });
  await currency.fill('twd');
  await expect(currency).toHaveValue('TWD');
  await page.keyboard.press('Escape');
  await page.getByLabel('Website').fill('https://acme.example.org');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: company, level: 1 })).toBeVisible();
  await expect(page.getByText('TWD', { exact: true })).toBeVisible();
  await expect(page.getByText(/Purchasing copies supplier companies/)).toBeVisible();

  // A part in the seeded category.
  const part = `Hex bolt ${id}`;
  await page.goto('/parts/new');
  await page.getByLabel('Name').fill(part);
  await page.getByRole('button', { name: 'Category' }).click();
  await page.getByRole('treeitem', { name: catalog.categoryName }).click();
  await page.getByLabel('Description').fill('Zinc plated');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: part, level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/parts\/[0-9a-f]{24}$/);

  // Set a parameter value on the part: the number is typed as written, with the template's unit.
  const lengthRow = page.getByRole('row', { name: new RegExp(`Length ${id}`) });
  await lengthRow.getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Set value' }).click();
  await page.getByLabel(`Length ${id}`, { exact: true }).fill('1 1/4');
  await page.getByRole('group', { name: `Edit Length ${id}` }).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: new RegExp(`Length ${id}.*1 1/4 mm`) })).toBeVisible();

  // A manufacturer part: pick the company by searching its alias.
  await page.getByRole('button', { name: 'Add manufacturer part' }).click();
  const mdialog = page.getByRole('dialog', { name: 'Add manufacturer part' });
  await mdialog.getByRole('combobox', { name: /^Manufacturer\s*\*?$/ }).fill(`Acme Fasteners ${id}`);
  await page.getByRole('option', { name: company }).click();
  await mdialog.getByLabel('MPN').fill(`HB-${id}`);
  await mdialog.getByRole('button', { name: 'Save' }).click();
  await expect(mdialog).toBeHidden();
  const mrow = page.getByRole('region', { name: 'Manufacturer parts' }).getByRole('row', { name: new RegExp(`HB-${id}`) });
  await expect(mrow).toBeVisible();
  await expect(mrow.getByRole('link', { name: company })).toHaveAttribute('href', /\/companies\/[0-9a-f]{24}$/);

  // A supplier part (the company is not a supplier yet: make it one first through its own page).
  await mrow.getByRole('link', { name: company }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('checkbox', { name: 'Supplier' }).check({ force: true });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  // The company's page lists the part with its name linked.
  await expect(page.getByRole('link', { name: part })).toBeVisible();
  await page.getByRole('link', { name: part }).first().click();

  await page.getByRole('button', { name: 'Add supplier part' }).click();
  const sdialog = page.getByRole('dialog', { name: 'Add supplier part' });
  await sdialog.getByRole('combobox', { name: /^Supplier\s*\*?$/ }).fill(company);
  await page.getByRole('option', { name: company }).click();
  await sdialog.getByLabel('SKU').fill(`SKU-${id}`);
  await sdialog.getByLabel('Pack quantity').fill('100');
  await sdialog.getByLabel('Manufacturer part').selectOption({ label: `HB-${id}` });
  await sdialog.getByRole('button', { name: 'Save' }).click();
  await expect(sdialog).toBeHidden();
  const srow = page.getByRole('region', { name: 'Supplier parts' }).getByRole('row', { name: new RegExp(`SKU-${id}`) });
  await expect(srow).toContainText('100');
  await expect(srow).toContainText(`HB-${id}`);

  // Deactivating the part asks first; inactive parts leave the default search.
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByText('Inactive').first()).toBeVisible();
  await page.goto(`/parts?q=${encodeURIComponent(part)}`);
  await expect(page.getByText('No parts found.')).toBeVisible();
  await page.goto(`/parts?q=${encodeURIComponent(part)}&status=all`);
  await expect(page.getByRole('link', { name: part })).toBeVisible();
  await context.close();
});
