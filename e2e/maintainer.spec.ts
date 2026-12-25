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

  // A company: a dialog over the companies list (/companies/new). The currency is a free input, uppercased as typed.
  const company = `Acme ${id}`;
  await page.getByRole('link', { name: 'Add company' }).click();
  await expect(page).toHaveURL('/companies/new');
  const cdialog = page.getByRole('dialog', { name: 'Add company' });
  await cdialog.getByLabel('Name').fill(company);
  await cdialog.getByLabel('Aliases').fill(`ACME-${id}\nAcme Fasteners ${id}`);
  await cdialog.locator('label').filter({ hasText: /^Manufacturer$/ }).click();
  const currency = cdialog.getByRole('combobox', { name: /^Default currency/ });
  await currency.fill('twd');
  await expect(currency).toHaveValue('TWD');
  await page.keyboard.press('Escape');
  await expect(cdialog).toBeVisible(); // Escape closed the suggestions, not the dialog
  await cdialog.getByLabel('Website').fill('https://acme.example.org');
  await cdialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: company, level: 1 })).toBeVisible();
  await expect(page.getByText('TWD', { exact: true })).toBeVisible();
  await expect(page.getByText(/Purchasing copies supplier companies/)).toBeVisible();

  // A part in the seeded category.
  const part = `Hex bolt ${id}`;
  await page.goto('/parts');
  await page.getByRole('link', { name: 'New part' }).click();
  await expect(page).toHaveURL('/parts/new');
  const pdialog = page.getByRole('dialog', { name: 'New part' });
  await pdialog.getByLabel('Name').fill(part);
  await pdialog.getByRole('combobox', { name: 'Category' }).fill(catalog.categoryName);
  await page.getByRole('option', { name: catalog.categoryName }).click();
  await pdialog.getByLabel('Description').fill('Zinc plated');
  await pdialog.getByRole('button', { name: 'Save' }).click();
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
  // The company is also a supplier: the supplier part for the same number can be created along with it.
  await mdialog.getByText('Also add it as a supplier part').click();
  const paired = mdialog.getByRole('group', { name: 'Supplier part' });
  await expect(paired.getByLabel('SKU')).toHaveValue(`HB-${id}`);
  await paired.getByLabel('Pack quantity').fill('50');
  await mdialog.getByRole('button', { name: 'Save' }).click();
  await expect(mdialog).toBeHidden();
  const pairedRow = page.getByRole('region', { name: 'Supplier parts' }).getByRole('row', { name: new RegExp(`HB-${id}`) });
  await expect(pairedRow).toContainText('50');
  const mrow = page.getByRole('region', { name: 'Manufacturer parts' }).getByRole('row', { name: new RegExp(`HB-${id}`) });
  await expect(mrow).toBeVisible();
  await expect(mrow.getByRole('link', { name: company })).toHaveAttribute('href', /\/companies\/[0-9a-f]{24}$/);

  // The company is a supplier and a manufacturer (the form starts with Supplier checked). Edit it in its dialog.
  await mrow.getByRole('link', { name: company }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const edialog = page.getByRole('dialog', { name: 'Edit company' });
  await expect(edialog.getByLabel('Name')).toHaveValue(company);
  await expect(edialog.getByRole('checkbox', { name: 'Supplier' })).toBeChecked();
  await expect(edialog.getByRole('checkbox', { name: 'Manufacturer' })).toBeChecked();
  await edialog.getByLabel('Website').fill('https://acme.example.org/about');
  await edialog.getByRole('button', { name: 'Save' }).click();
  await expect(edialog).toBeHidden();
  await expect(page.getByText('https://acme.example.org/about')).toBeVisible();
  // The company's page lists the part with its name linked.
  await expect(page.getByRole('link', { name: part }).first()).toBeVisible();
  await page.getByRole('link', { name: part }).first().click();

  await page.getByRole('button', { name: 'Add supplier part', exact: true }).first().click();
  const sdialog = page.getByRole('dialog', { name: 'Add supplier part' });
  await sdialog.getByRole('combobox', { name: /^Supplier\s*\*?$/ }).fill(company);
  await page.getByRole('option', { name: company }).click();
  await sdialog.getByLabel('SKU').fill(`SKU-${id}`);
  await sdialog.getByLabel('Pack quantity').fill('100');
  await sdialog.getByLabel('Manufacturer part').selectOption({ label: `HB-${id}` });
  // The barcode as printed; the Enter a scanner types after it does not save the form.
  const barcode = sdialog.getByLabel('Barcode (UPC or EAN)');
  await barcode.fill('4 006381 333931');
  await barcode.press('Enter');
  await expect(sdialog).toBeVisible();
  await expect(barcode).toHaveValue('4 006381 333931');
  await sdialog.getByRole('button', { name: 'Save' }).click();
  await expect(sdialog).toBeHidden();
  const srow = page.getByRole('region', { name: 'Supplier parts' }).getByRole('row', { name: new RegExp(`SKU-${id}`) });
  await expect(srow).toContainText('100');
  await expect(srow).toContainText(`HB-${id}`);
  await expect(srow).toContainText('Barcode 4006381333931');

  // The search finds the part by a piece of its MPN, and by a piece of a SKU; the row says who makes it.
  await page.goto('/parts');
  const found = page.getByRole('row', { name: new RegExp(part) });
  await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(`b-${id}`);
  await expect(page).toHaveURL(new RegExp(`[?&]q=b-${id}`));
  await expect(found).toContainText(`${company} · HB-${id}`);
  await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(`ku-${id}`);
  await expect(page).toHaveURL(new RegExp(`[?&]q=ku-${id}`));
  await expect(found).toBeVisible();
  // And by the complete barcode, also when typed in its printed groups.
  for (const q of ['4006381333931', '4 006381 333931']) {
    await page.goto('/parts');
    await page.getByPlaceholder('Search name, MPN, SKU or barcode').fill(q);
    await expect(page).toHaveURL(/[?&]q=4/);
    await expect(found).toBeVisible();
  }
  await found.getByRole('link', { name: part }).click();
  await expect(page.getByRole('heading', { name: part, level: 1 })).toBeVisible();

  // Deactivating the part asks first; inactive parts leave the default search.
  await page.getByRole('button', { name: 'More actions' }).first().click(); // the header's menu comes before the row menus
  await page.getByRole('menuitem', { name: 'Deactivate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByText('Inactive').first()).toBeVisible();
  await page.goto(`/parts?q=${encodeURIComponent(part)}`);
  await expect(page.getByText('No parts found.')).toBeVisible();
  await page.goto(`/parts?q=${encodeURIComponent(part)}&status=all`);
  await expect(page.getByRole('link', { name: part })).toBeVisible();
  await context.close();
});
