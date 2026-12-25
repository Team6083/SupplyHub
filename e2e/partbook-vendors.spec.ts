import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { apiAs, openWithToken, partbookAs } from './support/api';
import { runId } from './support/env';

// procurement-hub reads partbook with the realm's service account (client credentials, audience partbook-api). A
// supplier company created in the catalog is imported as a vendor, kept up to date by the sync, or linked to a local
// vendor of the same name; the company page then shows the purchasing side of the company.

/** A supplier company made in partbook by the maintainer. */
async function supplier(browser: Browser, request: APIRequestContext, name: string) {
  const maya = await openWithToken(browser, 'maya');
  const api = partbookAs(request, maya.token);
  const company = (await api<{ id: string }>('POST', '/companies', { name, website: 'https://supplier.example.org', isSupplier: true })).body;
  await maya.context.close();
  return { id: company.id, token: maya.token };
}

test('a purchaser sees a supplier company, imports it as a vendor, and the sync updates it', async ({ browser, playwright }) => {
  const request = await playwright.request.newContext();
  const name = `Catalog Supplier ${runId()}`;
  const company = await supplier(browser, request, name);

  const { context, page, token } = await openWithToken(browser, 'pat');
  const api = apiAs(request, token);

  // A supplier with no vendor yet: the company page says where to add one.
  await page.goto(`/companies/${company.id}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByRole('main').locator('a[href="/admin/vendors"]')).toBeVisible();

  const found = (await api<{ items: { id: string; vendorId: string | null }[] }>('GET', `/partbook/suppliers?q=${encodeURIComponent(name)}`)).body.items;
  expect(found.map((c) => c.id)).toEqual([company.id]);
  expect(found[0]?.vendorId).toBeNull();
  const vendor = (await api<{ id: string }>('POST', '/vendors/import-from-partbook', { partbookCompanyId: company.id })).body;
  expect(vendor).toMatchObject({ name, website: 'https://supplier.example.org', partbookCompanyId: company.id, active: true });

  const order = (await api<{ number: number }>('POST', '/vendor-orders', { vendorId: vendor.id })).body;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Purchasing settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vendor orders' })).toBeVisible();
  await expect(page.getByRole('link', { name: `VO-${order.number}` })).toBeVisible();

  // The vendor's name on the vendor list leads back to the company.
  await page.goto('/admin/vendors');
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(`/companies/${company.id}`);

  // Renamed in the catalog, then synced on demand.
  const renamed = `${name} renamed`;
  const maya = partbookAs(request, company.token);
  await maya('PATCH', `/companies/${company.id}`, { name: renamed }, (await maya('GET', `/companies/${company.id}`)).etag);
  await page.goto('/admin/vendors');
  await page.getByRole('button', { name: /^Sync/ }).click();
  await expect(async () => {
    const vendors = (await api<{ items: { id: string; name: string }[] }>('GET', '/vendors')).body.items;
    expect(vendors.find((v) => v.id === vendor.id)?.name).toBe(renamed);
  }).toPass({ timeout: 30_000 });
  await context.close();
});

// A company whose name a local vendor already has is skipped by the sync and listed as a name clash; the vendors page
// shows a notice for it, and the review dialog links the company to that vendor.
test('a purchaser links a name-clash supplier from the vendors page', async ({ browser, playwright }) => {
  const request = await playwright.request.newContext();
  const name = `Catalog Clash ${runId()}`;
  const { context, page, token } = await openWithToken(browser, 'pat');
  const api = apiAs(request, token);
  const vendor = (await api<{ id: string }>('POST', '/vendors', { name, aliases: [], defaultCurrency: 'USD' })).body;
  const company = await supplier(browser, request, name);

  // The old address of the vendor list leads to the one vendor screen.
  await page.goto('/purchasing/vendors');
  await expect(page).toHaveURL('/admin/vendors');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await page.getByRole('button', { name: `Link to ${name}`, exact: true }).click();
  await expect(page.getByText('Vendor linked.', { exact: true })).toBeVisible();
  const vendors = (await api<{ items: { id: string; partbookCompanyId: string | null }[] }>('GET', '/vendors')).body.items;
  expect(vendors.find((v) => v.id === vendor.id)?.partbookCompanyId).toBe(company.id);
  await context.close();
});
