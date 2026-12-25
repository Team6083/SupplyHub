import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { expectSignedIn } from './support/app';
import { openWithToken, partbookAs } from './support/api';
import { storageStatePath, type UserKey } from './support/env';
import { applySource, serveSourceFiles, SOURCE_COMPANY_NAME, SOURCE_PART_NAME } from './support/source';

/*
 * Screenshots of every page and the main dialogs and pickers, desktop and phone, saved to e2e/screenshots/ (git-ignored)
 * for review against the design rules. Run alone with `npm run e2e:screenshots`. The data is realistic and has no run id
 * in visible text: the seeding is idempotent (a name that exists is reused), so it can run against a fresh or a used
 * environment.
 */

type Api = ReturnType<typeof partbookAs>;
type Rec = { id: string; name?: string; version?: number };

/** Creates the record, or finds it by name when a previous run already did. */
async function ensure(api: Api, listPath: string, createPath: string, body: { name?: string; mpn?: string; sku?: string }, key: 'name' | 'mpn' | 'sku' = 'name'): Promise<Rec> {
  const wanted = body[key];
  const found = (await api<{ items: Record<string, unknown>[] }>('GET', `${listPath}${listPath.includes('?') ? '&' : '?'}limit=200`)).body.items.find((i) => i[key] === wanted);
  if (found) return found as unknown as Rec;
  return (await api<Rec>('POST', createPath, body)).body;
}

interface Seed {
  partId: string;
  templateId: string;
  companyId: string;
}

async function seed(browser: Browser): Promise<Seed> {
  const request = await (await import('@playwright/test')).request.newContext();
  const s = await openWithToken(browser, 'maya');
  const api = partbookAs(request, s.token);
  const cat = async (name: string, parentId?: string) => (await ensure(api, '/categories', '/categories', { name, ...(parentId ? { parentId } : {}) } as never)).id;
  const fasteners = await cat('Fasteners');
  const screws = await cat('Screws', fasteners);
  const machine = await cat('Machine screws', screws);
  const wood = await cat('Wood screws', screws);
  const nuts = await cat('Nuts', fasteners);
  const electronics = await cat('Electronics');
  const resistors = await cat('Resistors', electronics);
  const capacitors = await cat('Capacitors', electronics);

  const tpl = async (name: string, type: string, unit: string | null) =>
    (await ensure(api, '/parameter-templates', '/parameter-templates', { name, type, unit } as never)).id;
  const length = await tpl('Length', 'number', 'mm');
  const diameter = await tpl('Diameter', 'number', 'mm');
  const material = await tpl('Material', 'text', null);
  const resistance = await tpl('Resistance', 'number', 'Ω').catch(() => tpl('Resistance', 'number', null));
  for (const [category, templates] of [[machine, [length, diameter, material]], [resistors, [resistance]]] as const) {
    const b = await api('GET', `/categories/${category}/parameters`);
    if (((b.body as { items?: unknown[] }).items ?? []).length === 0) {
      await api('PUT', `/categories/${category}/parameters`, { parameters: templates.map((templateId, i) => ({ templateId, required: i === 0 })) }, b.etag);
    }
  }

  const part = (name: string, categoryId: string, extra: Record<string, unknown> = {}) => ensure(api, '/parts?status=all', '/parts', { name, categoryId, ...extra } as never);
  const template = await part('M3 machine screw', machine, {
    description: 'Pan head, Phillips drive, zinc plated. Sold by the hundred.', isTemplate: true, variantParameters: [length],
    parameters: [{ templateId: diameter, value: '3', unit: 'mm' }, { templateId: material, value: 'Steel' }],
  });
  for (const len of [6, 8, 10, 12, 16]) {
    await part(`M3 x ${len} machine screw`, machine, {
      description: `Variant of the M3 machine screw, ${len} mm long.`, variantOfId: template.id,
      parameters: [{ templateId: length, value: String(len), unit: 'mm' }],
    });
  }
  await part('M5 x 25 wood screw', wood, { description: 'Countersunk, for soft wood.' });
  await part('M4 hex nut', nuts, { description: 'DIN 934, stainless steel.' });
  await part('10 kΩ resistor, 0603', resistors, { description: 'Thick film, 1 %, 0.1 W.', parameters: [{ templateId: resistance, value: '10000', unit: 'Ω' }] });
  await part('100 nF ceramic capacitor', capacitors, { description: 'X7R, 50 V.' });
  await part('Breadboard', electronics);
  await part('Hookup wire, 22 AWG', electronics, { description: 'Stranded, cut to length from the workshop spool; no longer ordered from a supplier.', unit: 'm', isPurchaseable: false });

  const company = async (name: string, over: Record<string, unknown>) => (await ensure(api, '/companies', '/companies', { name, ...over } as never)).id;
  const acme = await company('Acme Fasteners', { isManufacturer: true, isSupplier: true, aliases: ['ACME', 'Acme Inc.'], website: 'https://acme.example.org', defaultCurrency: 'USD', description: 'Fasteners and hardware.' });
  const northwind = await company('Northwind Electronics', { isSupplier: true, aliases: ['NWE'], website: 'https://northwind.example.org', defaultCurrency: 'EUR' });
  const globex = await company('Globex Components', { isManufacturer: true, website: 'https://globex.example.org' });
  await company('Initech Supply', { isSupplier: true, defaultCurrency: 'TWD' });

  const mpart = await ensure(api, `/parts/${template.id}/manufacturer-parts?status=all`, `/parts/${template.id}/manufacturer-parts`, { companyId: acme, mpn: 'AF-M3-PAN' } as never, 'mpn');
  await ensure(api, `/parts/${template.id}/supplier-parts?status=all`, `/parts/${template.id}/supplier-parts`, { companyId: acme, manufacturerPartId: mpart.id, sku: 'ACME-100', gtin: '4006381333931', packQuantity: '100' } as never, 'sku');
  // Parts with several makers and with long numbers, for the parts list.
  const made = async (partId: string, companyId: string, mpn: string) =>
    ensure(api, `/parts/${partId}/manufacturer-parts?status=all`, `/parts/${partId}/manufacturer-parts`, { companyId, mpn } as never, 'mpn');
  await made(template.id, globex, 'GLX-PS-M3-PHILLIPS-ZN');
  const x6 = (await part('M3 x 6 machine screw', machine)).id;
  await made(x6, acme, 'AF-M3-006-PAN-PH-ZN');
  await made(x6, globex, 'GLX-91290A111');
  await made(x6, acme, 'AF-M3-006-WASHER');
  await made((await part('M3 x 8 machine screw', machine)).id, globex, 'GLX-PANHEAD-M3X8-A2-70-DIN7985-ZINC-0001');
  await ensure(api, `/parts/${template.id}/supplier-parts?status=all`, `/parts/${template.id}/supplier-parts`, { companyId: northwind, sku: 'NW-M3-500', packQuantity: '500', description: 'Bulk box' } as never, 'sku');
  await s.context.close();
  await request.dispose();
  return { partId: template.id, templateId: template.id, companyId: acme };
}

async function ready(page: Page, heading: string | RegExp, level = 1) {
  await expect(page.getByRole('heading', { name: heading, level })).toBeVisible();
  await expect(page.locator('[aria-busy="true"], .chakra-skeleton')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

for (const viewport of ['desktop', 'phone'] as const) {
  test(`screenshots: every page and dialog, ${viewport}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const ids = await seed(browser);
    const base = viewport === 'phone' ? devices['Pixel 7'] : devices['Desktop Chrome'];
    const open = async (user: UserKey) => {
      const context = await browser.newContext({ ...base, locale: 'en-US', timezoneId: 'UTC', storageState: storageStatePath(user) });
      return { context, page: await context.newPage() };
    };
    // Wait for opening animations (dialogs, popovers) to finish, so a screenshot never shows a half-faded surface.
    const shot = async (page: Page, name: string) => {
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
      await page.screenshot({ path: `e2e/screenshots/${viewport}-${name}.png`, fullPage: true });
    };

    const { context, page } = await open('maya');
    await page.goto('/parts');
    await expectSignedIn(page, 'maya');
    await ready(page, 'Parts');
    await expect(page.getByRole('link', { name: 'Breadboard' })).toBeVisible();
    await shot(page, 'parts');

    await page.getByRole('button', { name: /Filter/ }).click();
    await shot(page, 'parts-filter');
    await page.keyboard.press('Escape');

    // The category tree: beside the list on a desktop, in a drawer on a phone.
    if (viewport === 'phone') await page.getByRole('button', { name: 'Categories', exact: true }).click();
    const tree = page.getByRole('navigation', { name: 'Categories' });
    await tree.getByRole('searchbox').fill('screw');
    await expect(tree.getByRole('link', { name: 'Machine screws' })).toBeVisible();
    await shot(page, viewport === 'phone' ? 'parts-category-drawer' : 'parts-category-search');
    await tree.getByRole('link', { name: 'Machine screws' }).click();
    await expect(page.getByRole('link', { name: '5 variants' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'M3 x 6 machine screw' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await shot(page, 'parts-by-category');
    // Long part numbers wrap inside the name: the list never scrolls sideways.
    expect(await page.getByRole('table').evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(0);

    // Applied filters as chips.
    await page.goto(`${page.url()}&status=all&isPurchaseable=true&trackingMode=quantity`);
    await ready(page, 'Parts');
    await expect(page.getByRole('group', { name: 'Applied filters' })).toBeVisible();
    await expect(page.getByRole('link', { name: '5 variants' })).toBeVisible();
    await shot(page, 'parts-chips');

    // Some variants match the search: the template part's row says how many, and leads to just those.
    await page.goto('/parts?q=x+1');
    await ready(page, 'Parts');
    await expect(page.getByRole('link', { name: '3 of 5 variants match' })).toBeVisible();
    await shot(page, 'parts-variants-matching');
    await page.getByRole('link', { name: '3 of 5 variants match' }).click();
    await expect(page.getByRole('group', { name: 'Applied filters' })).toContainText('Variants of M3 machine screw');
    await expect(page.getByRole('link', { name: 'M3 x 16 machine screw' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'M3 x 6 machine screw' })).toHaveCount(0);
    await shot(page, 'parts-variants');

    // Found by a piece of an MPN of a variant; in the variant's row the number that matched is the one shown, with the
    // others behind "+N more".
    await page.goto('/parts?q=91290a');
    await ready(page, 'Parts');
    await page.getByRole('link', { name: '1 of 5 variants match' }).click();
    await expect(page.getByRole('row', { name: /M3 x 6 machine screw/ })).toContainText('Globex Components · GLX-91290A111');
    await page.getByRole('button', { name: '+2 more: Manufacturer parts' }).click();
    await expect(page.getByRole('dialog', { name: 'Manufacturer parts' })).toContainText('AF-M3-006-WASHER');
    await shot(page, 'parts-part-number-search');
    await page.keyboard.press('Escape');

    await page.goto(`/parts/${ids.partId}`);
    await ready(page, 'M3 machine screw');
    await expect(page.getByRole('table', { name: 'Manufacturer parts' }).getByText('AF-M3-PAN')).toBeVisible();
    await expect(page.getByRole('link', { name: 'M3 x 16 machine screw' })).toBeVisible();
    await shot(page, 'part');

    // A manufacturer part with its supplier part (not saved). The dialog's body scrolls: the top and the end.
    await page.getByRole('button', { name: 'Add manufacturer part' }).click();
    const adding = page.getByRole('dialog', { name: 'Add manufacturer part' });
    await adding.getByRole('combobox', { name: /^Manufacturer/ }).fill('Acme');
    await page.getByRole('option', { name: 'Acme Fasteners' }).click();
    await adding.getByLabel('MPN').fill('AF-M3-CSK');
    await adding.getByLabel('Link').fill('https://acme.example.org/parts/af-m3-csk');
    await adding.getByText('Also add it as a supplier part').click();
    await expect(adding.getByRole('group', { name: 'Supplier part' }).getByLabel('SKU')).toHaveValue('AF-M3-CSK');
    await adding.getByLabel('Barcode (UPC or EAN)').fill('012345678905');
    await shot(page, 'manufacturer-part-with-supplier');
    await adding.getByRole('group', { name: 'Supplier part' }).getByLabel('Description').scrollIntoViewIfNeeded();
    await shot(page, 'manufacturer-part-with-supplier-end');
    await adding.getByRole('button', { name: 'Cancel' }).click();

    // A supplier part prefilled from a manufacturer part.
    await page.getByRole('region', { name: 'Manufacturer parts' }).getByRole('button', { name: 'More actions' }).first().click();
    await page.getByRole('menuitem', { name: 'Add supplier part from this' }).click();
    await expect(page.getByRole('dialog', { name: 'Add supplier part' }).getByLabel('SKU')).toHaveValue('AF-M3-PAN');
    await shot(page, 'supplier-part-prefilled');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // A supplier part with a barcode, and the message for a mistyped one (not saved).
    await page.getByRole('region', { name: 'Supplier parts' }).getByRole('row', { name: /ACME-100/ }).getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const editing = page.getByRole('dialog', { name: 'Edit supplier part' });
    await expect(editing.getByLabel('Barcode (UPC or EAN)')).toHaveValue('4006381333931');
    await editing.getByLabel('Barcode (UPC or EAN)').fill('4006381333932');
    await editing.getByRole('button', { name: 'Save' }).click();
    await expect(editing.getByText('The check digit does not match')).toBeVisible();
    await shot(page, 'supplier-part-edit-barcode');
    await editing.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Name')).toBeVisible();
    await shot(page, 'part-edit');
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.goto('/parts/new');
    await expect(page.getByRole('dialog', { name: 'New part' })).toBeVisible();
    await shot(page, 'part-new');
    await page.goto(`/parts/${ids.partId}`);
    await ready(page, 'M3 machine screw');
    await page.getByRole('button', { name: 'New variant' }).click();
    // The template part's variants fill in the length: the dialog asks for it.
    await expect(page.getByRole('dialog', { name: /New variant of/ }).getByLabel('Length', { exact: true })).toBeVisible();
    await shot(page, 'part-new-variant');

    await page.goto('/companies');
    await ready(page, 'Companies');
    await expect(page.getByRole('link', { name: 'Acme Fasteners', exact: true })).toBeVisible();
    await shot(page, 'companies');
    await page.goto('/companies/new');
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot(page, 'company-new');
    await page.goto(`/companies/${ids.companyId}`);
    await ready(page, 'Acme Fasteners');
    await expect(page.getByRole('link', { name: 'M3 machine screw' }).first()).toBeVisible();
    await shot(page, 'company');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot(page, 'company-edit');
    await page.keyboard.press('Escape');

    // The category tree taken off the page, on a desktop only; pinned again for the shots that follow.
    if (viewport === 'desktop') {
      await page.goto('/parts');
      await ready(page, 'Parts');
      await page.getByRole('button', { name: 'Collapse category sidebar' }).click();
      await expect(page.getByRole('link', { name: 'Breadboard' })).toBeVisible();
      // At rest: no tooltip-like focus or hover on the rail.
      await page.getByRole('button', { name: 'Categories', exact: true }).blur();
      await page.mouse.move(1200, 700);
      await shot(page, 'parts-sidebar-collapsed');
      await page.getByRole('button', { name: 'Categories', exact: true }).hover();
      await expect(page.getByRole('navigation', { name: 'Categories' }).getByRole('link', { name: 'Fasteners' })).toBeVisible();
      await shot(page, 'parts-sidebar-panel');
      await page.getByRole('button', { name: 'Pin category sidebar' }).click();
    }

    // A part managed in git: the suggested change, as a form and as a diff.
    const managed = await applySource(await (await import('@playwright/test')).request.newContext());
    await serveSourceFiles(context);
    await page.goto(`/parts/${managed.partId}`);
    await ready(page, SOURCE_PART_NAME);
    await expect(page.getByRole('button', { name: 'Suggest a change' })).toBeVisible();
    await shot(page, 'part-managed');
    await page.getByRole('button', { name: 'Suggest a change' }).click();
    const suggest = page.getByRole('dialog', { name: 'Suggest a change' });
    await expect(suggest.getByLabel('Width', { exact: true })).toHaveValue('20');
    // The dialog's body scrolls: the top and the end of each step.
    await shot(page, 'suggest-form');
    await suggest.getByLabel('Width', { exact: true }).fill('25');
    await suggest.getByLabel('Finish').scrollIntoViewIfNeeded();
    await shot(page, 'suggest-form-parameters');
    await suggest.getByLabel('Finish').selectOption('Anodised');
    await suggest.getByRole('button', { name: 'Review change' }).click();
    await expect(suggest.getByRole('region', { name: 'Changes to the file' })).toContainText('+    value: 25');
    await shot(page, 'suggest-diff');
    await suggest.getByRole('button', { name: '1. Copy new content' }).scrollIntoViewIfNeeded();
    await shot(page, 'suggest-diff-end');
    await page.keyboard.press('Escape');
    await expect(suggest).toHaveCount(0);

    // The same for its rows and for a managed company.
    for (const [section, name, filled, value] of [
      ['Manufacturer parts', 'manufacturer-part', 'MPN', 'SW-LB-M3'],
      ['Supplier parts', 'supplier-part', 'SKU', 'SW-SHOP-M3'],
    ] as const) {
      await page.getByRole('region', { name: section }).getByRole('button', { name: /actions|more/i }).first().click();
      await page.getByRole('menuitem', { name: 'Suggest a change' }).click();
      await expect(suggest.getByLabel(filled)).toHaveValue(value);
      await shot(page, `suggest-${name}`);
      await page.keyboard.press('Escape');
      await expect(suggest).toHaveCount(0);
    }
    await page.goto(`/companies/${managed.companyId}`);
    await ready(page, SOURCE_COMPANY_NAME);
    await expect(page.getByRole('button', { name: 'Suggest a change' })).toBeVisible();
    await shot(page, 'company-managed');
    await page.getByRole('button', { name: 'Suggest a change' }).click();
    await expect(suggest.getByLabel('Name')).toHaveValue(SOURCE_COMPANY_NAME);
    await shot(page, 'suggest-company');
    await suggest.getByLabel('Aliases').fill('SampleWorks\nworks.example.org\nSample workshop');
    await suggest.getByRole('button', { name: 'Review change' }).click();
    await expect(suggest.getByRole('region', { name: 'Changes to the file' })).toContainText('+  - Sample workshop');
    await shot(page, 'suggest-company-diff');
    await page.keyboard.press('Escape');

    await page.goto('/nothing-here');
    await ready(page, 'Page not found');
    await shot(page, 'not-found');
    await context.close();

    const plain = await open('nora');
    await plain.page.goto('/parts');
    await expect(plain.page.getByRole('heading', { name: 'No access to the part catalog' })).toBeVisible();
    await shot(plain.page, 'no-access');
    await plain.context.close();
  });
}
