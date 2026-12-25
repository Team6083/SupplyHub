import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { apiAs, openWithToken, partbookAs } from './support/api';
import { runId } from './support/env';

// procurement-hub reads partbook with the realm's service account (client credentials, audience partbook-api). A
// supplier company created in the catalog is made a vendor from its page, kept up to date by the sync, or linked to a
// local vendor of the same name; the company page then shows the purchasing side of the company.

/** A supplier company made in partbook by the maintainer. */
async function supplier(browser: Browser, request: APIRequestContext, name: string) {
  const maya = await openWithToken(browser, 'maya');
  const api = partbookAs(request, maya.token);
  const company = (await api<{ id: string }>('POST', '/companies', { name, website: 'https://supplier.example.org', isSupplier: true })).body;
  await maya.context.close();
  return { id: company.id, token: maya.token };
}

test('a purchaser sees a supplier company, opens it for purchasing, and the sync updates it', async ({ browser, playwright }) => {
  const request = await playwright.request.newContext();
  const name = `Catalog Supplier ${runId()}`;
  const company = await supplier(browser, request, name);

  const { context, page, token } = await openWithToken(browser, 'pat');
  const api = apiAs(request, token);

  const found = (await api<{ items: { id: string; vendorId: string | null }[] }>('GET', `/partbook/suppliers?q=${encodeURIComponent(name)}`)).body.items;
  expect(found.map((c) => c.id)).toEqual([company.id]);
  expect(found[0]?.vendorId).toBeNull();

  // A supplier with no vendor yet: the company page makes one.
  await page.goto(`/companies/${company.id}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Use for purchasing' }).click();
  await expect(page.getByText('Purchasing status')).toBeVisible();
  const vendors = async () => (await api<{ items: { id: string; name: string; website: string; partbookCompanyId: string | null; active: boolean }[] }>('GET', '/vendors')).body.items;
  const vendor = (await vendors()).find((v) => v.partbookCompanyId === company.id)!;
  expect(vendor).toMatchObject({ name, website: 'https://supplier.example.org', active: true });

  const order = (await api<{ number: number }>('POST', '/vendor-orders', { vendorId: vendor.id })).body;
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit purchasing settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vendor orders' })).toBeVisible();
  await expect(page.getByRole('link', { name: `VO-${order.number}` })).toBeVisible();

  // Renamed in the catalog, then synced on demand.
  const renamed = `${name} renamed`;
  const maya = partbookAs(request, company.token);
  await maya('PATCH', `/companies/${company.id}`, { name: renamed }, (await maya('GET', `/companies/${company.id}`)).etag);
  await api('POST', '/vendors/sync-partbook');
  await expect(async () => {
    expect((await vendors()).find((v) => v.id === vendor.id)?.name).toBe(renamed);
  }).toPass({ timeout: 30_000 });
  await context.close();
});

// A company whose name a local vendor already has is skipped by the sync and listed as a name clash; the companies page
// shows a notice for it, and the review dialog links the company to that vendor.
test('a purchaser links a name-clash supplier from the companies page', async ({ browser, playwright }) => {
  const request = await playwright.request.newContext();
  const name = `Catalog Clash ${runId()}`;
  const { context, page, token } = await openWithToken(browser, 'pat');
  const api = apiAs(request, token);
  const vendor = (await api<{ id: string }>('POST', '/vendors', { name, aliases: [], defaultCurrency: 'USD' })).body;
  const company = await supplier(browser, request, name);

  // The old addresses of the vendor list lead to the companies.
  for (const old of ['/admin/vendors', '/purchasing/vendors']) {
    await page.goto(old);
    await expect(page).toHaveURL('/companies');
  }
  await expect(page.getByRole('table', { name: 'Vendors not in the company list' }).getByRole('row').filter({ hasText: name })).toBeVisible();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await page.getByRole('button', { name: `Link to ${name}`, exact: true }).click();
  await expect(page.getByText('Vendor linked.', { exact: true })).toBeVisible();
  const vendors = (await api<{ items: { id: string; partbookCompanyId: string | null }[] }>('GET', '/vendors')).body.items;
  expect(vendors.find((v) => v.id === vendor.id)?.partbookCompanyId).toBe(company.id);
  await context.close();
});

test('a vendor that is not in the company list is added to it from the companies page', async ({ browser, playwright }) => {
  const request = await playwright.request.newContext();
  const name = `Loose Vendor ${runId()}`;
  const { context, page, token } = await openWithToken(browser, 'olga');
  const api = apiAs(request, token);
  const vendor = (await api<{ id: string }>('POST', '/vendors', { name, aliases: [], defaultCurrency: 'USD', website: 'https://loose.example.org' })).body;

  await page.goto('/companies');
  const row = page.getByRole('table', { name: 'Vendors not in the company list' }).getByRole('row').filter({ hasText: name });
  await row.getByRole('button', { name: 'Add to company list' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue(name);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Vendor linked.', { exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);

  const vendors = (await api<{ items: { id: string; partbookCompanyId: string | null }[] }>('GET', '/vendors')).body.items;
  const companyId = vendors.find((v) => v.id === vendor.id)?.partbookCompanyId;
  expect(companyId).toBeTruthy();
  await page.goto(`/companies/${companyId}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByText('Purchasing status')).toBeVisible();
  await context.close();
});
