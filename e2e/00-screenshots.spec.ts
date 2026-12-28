import { devices, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { expectSignedIn } from './support/app';
import { openWithToken, partbookAs } from './support/api';
import { seedPurchasing } from './support/screenshotData';
import { serveScanTally, type StubJob } from './support/scantally';
import { API_URL, storageStatePath, type UserKey } from './support/env';
import { applySource, serveSourceFiles, SOURCE_COMPANY_NAME, SOURCE_PART_NAME } from './support/source';

/*
 * Screenshots of every page and the main dialogs and pickers, desktop and phone, saved to e2e/screenshots/ (git-ignored)
 * for review against the design rules. Run alone with `npm run e2e:screenshots`. The data is realistic and has no run id
 * in visible text: the seeding is idempotent (a name that exists is reused), so it can run against a fresh or a used
 * environment.
 */

/** Part images are links to other hosts: these are answered here, nothing is asked of a real one. */
const IMAGE_HOST = 'https://images.example.org';
const image = (name: string, alt: string | null = null) => [{ url: `${IMAGE_HOST}/${name}.svg`, alt }];

async function serveImages(context: BrowserContext): Promise<void> {
  // Not square, so that the screenshots show nothing is cropped.
  const body = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect x="20" y="70" width="60" height="60" fill="#555"/><rect x="80" y="88" width="220" height="24" fill="#888"/></svg>';
  await context.route(`${IMAGE_HOST}/**`, (route) => route.fulfill({ body, contentType: 'image/svg+xml' }));
}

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
  /** A supplier whose name a local vendor uses, and one with no vendor at all. */
  northwindId: string;
  initechId: string;
  /** A part with many parameters. */
  motorId: string;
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
  const nut = await part('M4 hex nut', nuts, { description: 'DIN 934, stainless steel.' });
  const resistor = await part('10 kΩ resistor, 0603', resistors, { description: 'Thick film, 1 %, 0.1 W.', parameters: [{ templateId: resistance, value: '10000', unit: 'Ω' }] });
  // Added after creating, so that a part found from an earlier run gets one too. The other parts have none.
  const pictured = async (id: string, images: ReturnType<typeof image>) => {
    const found = await api<{ images: unknown[] }>('GET', `/parts/${id}`);
    if (found.body.images.length === 0) await api('PATCH', `/parts/${id}`, { images }, found.etag);
  };
  await pictured(template.id, image('m3-machine-screw', 'Pan head screw, side view'));
  await pictured(nut.id, image('m4-hex-nut'));
  await pictured(resistor.id, image('resistor-0603'));
  await part('100 nF ceramic capacitor', capacitors, { description: 'X7R, 50 V.' });
  await part('Breadboard', electronics);
  await part('Hookup wire, 22 AWG', electronics, { description: 'Stranded, cut to length from the workshop spool; no longer ordered from a supplier.', unit: 'm', isPurchaseable: false });

  const company = async (name: string, over: Record<string, unknown>) => (await ensure(api, '/companies', '/companies', { name, ...over } as never)).id;
  const acme = await company('Acme Fasteners', { isManufacturer: true, isSupplier: true, aliases: ['ACME', 'Acme Inc.'], website: 'https://acme.example.org', defaultCurrency: 'USD', description: 'Fasteners and hardware.' });
  const northwind = await company('Northwind Electronics', { isSupplier: true, aliases: ['NWE'], website: 'https://northwind.example.org', defaultCurrency: 'EUR' });
  const globex = await company('Globex Components', { isManufacturer: true, website: 'https://globex.example.org' });
  const initech = await company('Initech Supply', { isSupplier: true, defaultCurrency: 'TWD' });

  const mpart = await ensure(api, `/parts/${template.id}/manufacturer-parts?status=all`, `/parts/${template.id}/manufacturer-parts`, { companyId: acme, mpn: 'AF-M3-PAN', url: 'https://acme.example.org/parts/af-m3-pan' } as never, 'mpn');
  await ensure(api, `/parts/${template.id}/supplier-parts?status=all`, `/parts/${template.id}/supplier-parts`, { companyId: acme, manufacturerPartId: mpart.id, sku: 'ACME-100', url: 'https://www.acme.example.org/shop/acme-100?pack=100', gtin: '4006381333931', packQuantity: '100' } as never, 'sku');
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
  // A part with many parameters, in a category of its own so that the lists of the others keep their columns.
  const motors = await cat('Motors', electronics);
  const motorParameters: [string, string | null][] = [
    ['Rated voltage', '12 V'], ['No-load speed', '11000 rpm'], ['Rated current', '1.2 A'], ['Stall current', '8 A'],
    ['Rated torque', '4.5 mN·m'], ['Stall torque', null], ['Shaft diameter', '3.175 mm'], ['Body diameter', '27.7 mm'],
    ['Body length', '37.8 mm'], ['Mounting holes', '2 x M3, 16 mm apart'], ['Weight', '86 g'], ['Gear ratio', null],
    ['Terminals', 'Solder lugs, with a suppression capacitor between them and one from each lug to the case'],
    ['Direction of rotation', 'Reversible'],
  ];
  const motorTemplates: string[] = [];
  for (const [name] of motorParameters) motorTemplates.push(await tpl(name, 'text', null));
  const bound = await api('GET', `/categories/${motors}/parameters`);
  if (((bound.body as { items?: unknown[] }).items ?? []).length === 0) {
    await api('PUT', `/categories/${motors}/parameters`, { parameters: motorTemplates.map((templateId) => ({ templateId, required: false })) }, bound.etag);
  }
  const motor = await part('DC motor, type 540', motors, {
    description: 'Brushed, for small drivetrains.',
    parameters: motorParameters.flatMap(([, value], i) => (value === null ? [] : [{ templateId: motorTemplates[i]!, value }])),
  });
  await s.context.close();
  await request.dispose();
  return { motorId: motor.id, partId: template.id, templateId: template.id, companyId: acme, northwindId: northwind, initechId: initech };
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
      await serveImages(context);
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
    const tree = page.getByRole('navigation', { name: 'Categories', exact: true });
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

    // A variant without an image of its own shows the template part's.
    await page.getByRole('link', { name: 'M3 x 16 machine screw' }).click();
    await ready(page, 'M3 x 16 machine screw');
    await expect(page.getByText('Image of the template part')).toBeVisible();
    // It has no manufacturer or supplier part: a variant's page says so.
    await expect(page.getByText('No manufacturer parts.')).toBeVisible();
    await expect(page.getByText('No supplier parts.')).toBeVisible();
    await shot(page, 'part-variant');
    await page.goto(`/parts/${ids.motorId}`);
    await ready(page, 'DC motor, type 540');
    await expect(page.getByRole('list', { name: 'Parameters' }).getByRole('listitem').filter({ hasText: 'Direction of rotation' })).toContainText('Reversible');
    await shot(page, 'part-many-parameters');
    await page.getByRole('listitem').filter({ hasText: 'Rated torque' }).getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit Rated torque' }).getByLabel('Rated torque', { exact: true })).toBeFocused();
    await shot(page, 'part-parameter-edit');
    await page.keyboard.press('Escape');
    await page.goto(`/parts/${ids.partId}`);
    await ready(page, 'M3 machine screw');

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
      await expect(page.getByRole('navigation', { name: 'Categories', exact: true }).getByRole('link', { name: 'Fasteners' })).toBeVisible();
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

const PARCEL_COUNT: StubJob = {
  id: 'job-screens-parcels', name: 'Monday parcel count', closedDaysAgo: 1,
  lines: [
    { lineType: 'sku', sku: 'AF-BRG-8F', displayName: 'Flanged bearing 8 mm', location: 'A-1', barcode: '4006381333931', quantity: 16 },
    { lineType: 'sku', sku: 'AF-BRG-8F', displayName: 'Flanged bearing 8 mm', location: 'B-3', barcode: '4006381333931', quantity: 4 },
    { lineType: 'sku', sku: 'DP-M2212', displayName: 'Brushless motor 2212', location: 'A-1', barcode: '012345678905', quantity: 6 },
    { lineType: 'unknown', barcode: '4901234567894', location: 'A-2', quantity: 2 },
    { lineType: 'sku', sku: 'WIRE-18AWG', displayName: 'Silicone wire 18 AWG', location: 'A-2', barcode: '4901234567000', quantity: 0 },
  ],
};

for (const viewport of ['desktop', 'phone'] as const) {
  test(`screenshots: purchasing pages and dialogs, ${viewport}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const ids = await seed(browser);
    const request = await (await import('@playwright/test')).request.newContext();
    const data = await seedPurchasing(browser, request, { acme: ids.companyId, northwind: ids.northwindId });
    const phone = viewport === 'phone';
    const base = phone ? devices['Pixel 7'] : devices['Desktop Chrome'];
    const open = async (user: UserKey, path: string) => {
      const context = await browser.newContext({ ...base, locale: 'en-US', timezoneId: 'UTC', storageState: storageStatePath(user) });
      await serveImages(context);
      await serveScanTally(context, [PARCEL_COUNT]);
      const page = await context.newPage();
      await page.goto(path);
      await expectSignedIn(page, user);
      return { context, page };
    };
    const shot = async (page: Page, name: string) => {
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
      await page.screenshot({ path: `e2e/screenshots/${viewport}-${name}.png`, fullPage: true });
    };
    const visit = async (page: Page, path: string, heading: string | RegExp, name?: string) => {
      await page.goto(path);
      await ready(page, heading);
      if (name) await shot(page, name);
    };
    /** Shoots the open dialog and closes it without doing anything. */
    const dialogShot = async (page: Page, title: string | RegExp, name: string) => {
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.chakra-skeleton')).toHaveCount(0);
      await shot(page, name);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    };
    const rowMenu = async (page: Page, row: string | RegExp, item: string) => {
      await page.getByRole('row', { name: row }).first().getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: item, exact: true }).click();
    };
    const select = async (page: Page, row: string | RegExp) =>
      page.getByRole('row', { name: row }).getByRole('checkbox', { name: 'Select row' }).dispatchEvent('click');
    /** A batch's action: a button on a desktop, an item of the one menu on a phone. */
    const batchAction = async (page: Page, action: string) => {
      if (phone) {
        await page.getByRole('button', { name: 'Batch actions' }).click();
        await page.getByRole('menuitem', { name: action, exact: true }).click();
      } else await page.getByRole('button', { name: action, exact: true }).click();
    };
    const batch = (id: string) => `/batches/${id}`;

    // The team admin: home, batches and their dialogs, the team.
    const tara = await open('tara', '/');
    await ready(tara.page, 'Home');
    await shot(tara.page, 'home-team-admin');
    if (phone) {
      await tara.page.getByRole('button', { name: 'Open menu' }).click();
      await dialogShot(tara.page, 'Menu', 'menu');
    }
    await visit(tara.page, '/batches', 'Purchasing', 'batches');
    await tara.page.getByRole('button', { name: 'New batch' }).click();
    await dialogShot(tara.page, 'New batch', 'batch-new');

    await visit(tara.page, batch(data.batches.collecting), /Sensor restock/, 'batch-collecting');
    await tara.page.getByRole('button', { name: 'Add item' }).click();
    await dialogShot(tara.page, 'Add item', 'batch-add-item');
    await batchAction(tara.page, 'Edit');
    await dialogShot(tara.page, 'Edit batch', 'batch-edit');

    await visit(tara.page, batch(data.batches.reviewing), /Arm prototype/, 'batch-reviewing');
    await select(tara.page, /Limit switch with roller/);
    await expect(tara.page.getByRole('region', { name: /selected$/ })).toBeVisible();
    await shot(tara.page, 'batch-reviewing-selected');
    await tara.page.getByRole('region', { name: /selected$/ }).getByRole('button', { name: 'Return', exact: true }).click();
    await dialogShot(tara.page, 'Return', 'batch-return');

    await visit(tara.page, batch(data.batches.draft), /Ground station upgrade/, 'batch-draft');
    await batchAction(tara.page, 'Open for items');
    await dialogShot(tara.page, 'Open for items', 'batch-open');
    await visit(tara.page, batch(data.batches.proposed), /Workshop consumables/, 'batch-proposed');

    await visit(tara.page, batch(data.batches.approved), /Spring drivetrain parts/, 'batch-purchasing');
    for (const tab of ['Purchasing', 'Timeline']) {
      await tara.page.getByRole('tab', { name: tab, exact: true }).click();
      await ready(tara.page, /Spring drivetrain parts/);
      await shot(tara.page, `batch-tab-${tab.toLowerCase()}`);
    }

    const team = `/teams/${data.teamSlug}`;
    await visit(tara.page, team, 'Rover team', 'team');
    await visit(tara.page, `${team}/members`, 'Rover team', 'team-members');
    await tara.page.getByRole('button', { name: 'Add member' }).click();
    await dialogShot(tara.page, 'Add member', 'team-add-member');
    await visit(tara.page, `${team}/settings`, 'Rover team', 'team-settings');
    await visit(tara.page, `${team}/settings/subgroups`, 'Rover team', 'team-subgroups');
    await tara.page.getByRole('button', { name: 'Add subgroup' }).click();
    await dialogShot(tara.page, 'Add subgroup', 'team-add-subgroup');
    await tara.context.close();

    // A member: home, their own unsubmitted draft, proposing a batch.
    const alice = await open('alice', '/');
    await ready(alice.page, 'Home');
    await shot(alice.page, 'home-member');
    await visit(alice.page, batch(data.batches.memberDraft), /Field trial spares/, 'batch-proposal-draft');
    await visit(alice.page, '/batches', 'Purchasing');
    await alice.page.getByRole('button', { name: 'Propose batch' }).click();
    await dialogShot(alice.page, 'New batch', 'batch-propose');
    await alice.context.close();

    // The purchaser: the queue, orders, receiving, rates, the companies with their vendors.
    const pat = await open('pat', '/');
    await ready(pat.page, 'Home');
    await shot(pat.page, 'home-purchaser');
    await visit(pat.page, '/purchasing', 'Purchasing', 'purchasing');
    await select(pat.page, /Carbon tube 10 mm/);
    await pat.page.getByRole('region', { name: /selected$/ }).getByRole('button', { name: 'Add to order' }).click();
    await dialogShot(pat.page, 'Add to a vendor order', 'purchasing-add-to-order');
    await visit(pat.page, '/vendor-orders', 'Purchasing', 'vendor-orders');

    await visit(pat.page, `/vendor-orders/${data.placedOrderId}`, /VO-\d+/, 'vendor-order-placed');
    await pat.page.getByRole('button', { name: 'Add cost or adjustment' }).click();
    await dialogShot(pat.page, 'Add cost or adjustment', 'vendor-order-add-cost');
    await visit(pat.page, `/vendor-orders/${data.draftOrderId}`, /VO-\d+/, 'vendor-order-draft');
    await pat.page.getByRole('button', { name: 'Add line' }).click();
    await dialogShot(pat.page, 'Add line', 'vendor-order-add-line');
    await rowMenu(pat.page, /Brushless motor 2212/, 'Edit line');
    await dialogShot(pat.page, 'Edit line', 'vendor-order-edit-line');

    await visit(pat.page, '/receiving', 'Purchasing', 'receiving');
    await rowMenu(pat.page, /damaged/, 'Settle problem');
    await dialogShot(pat.page, 'Settle problem', 'receiving-settle-problem');
    await visit(pat.page, '/deliveries', 'Purchasing', 'deliveries');
    await visit(pat.page, `/deliveries/${data.matchedDeliveryId}`, /DL-\d+/, 'delivery');

    await visit(pat.page, '/companies', 'Companies');
    await expect(pat.page.getByRole('heading', { name: 'Vendors not in the company list' })).toBeVisible();
    await shot(pat.page, 'companies-vendors');
    await rowMenu(pat.page, /DigiParts/, 'Edit');
    await dialogShot(pat.page, 'Edit vendor', 'companies-vendor-edit');
    await pat.page.getByRole('button', { name: 'Review', exact: true }).click();
    await expect(pat.page.getByRole('button', { name: 'Link to Northwind Electronics' })).toBeVisible();
    await dialogShot(pat.page, /not imported/, 'companies-vendor-conflicts');
    await visit(pat.page, '/admin/reference-rates', 'Reference rates', 'admin-reference-rates');

    await visit(pat.page, `/companies/${ids.companyId}`, 'Acme Fasteners');
    await expect(pat.page.getByRole('heading', { name: 'Vendor orders' })).toBeVisible();
    await expect(pat.page.locator('[aria-busy="true"], .chakra-skeleton')).toHaveCount(0);
    await shot(pat.page, 'company-purchasing');
    await pat.page.getByRole('button', { name: 'Edit purchasing settings' }).click();
    await dialogShot(pat.page, 'Purchasing settings', 'company-vendor-edit');
    await visit(pat.page, `/companies/${ids.initechId}`, 'Initech Supply');
    // On a used environment a vendor sync (partbook-vendors.spec.ts) may have given this supplier a vendor by now.
    const use = pat.page.getByRole('button', { name: 'Use for purchasing' });
    await expect(use.or(pat.page.getByRole('heading', { name: 'Vendor orders' }))).toBeVisible();
    if (await use.isVisible()) await shot(pat.page, 'company-without-vendor');
    await pat.context.close();

    // The system admin: creating a team, role mappings.
    const sys = await open('sysadmin', '/');
    await ready(sys.page, 'Home');
    await sys.page.getByRole('button', { name: 'Create team' }).click();
    await dialogShot(sys.page, 'Create team', 'team-create');
    // Only a system admin may change a rate; the purchaser above sees the same page read-only.
    await visit(sys.page, '/admin/reference-rates', 'Admin', 'admin-reference-rates-sysadmin');
    await rowMenu(sys.page, /USD/, 'Edit rate');
    await dialogShot(sys.page, 'Edit rate', 'admin-reference-rate-edit');
    await visit(sys.page, '/admin/role-mappings', 'Admin', 'admin-role-mappings');
    await sys.page.getByRole('button', { name: 'Create rule' }).click();
    await dialogShot(sys.page, 'Create rule', 'admin-role-mapping-create');
    await sys.context.close();

    // The receiver: a new box by hand and from scan results (nothing is saved), matching a delivery.
    const rita = await open('rita', '/deliveries/new');
    await ready(rita.page, 'Register a box');
    await shot(rita.page, 'delivery-new');
    await rita.page.getByRole('button', { name: 'Fill from scan results' }).click();
    const scan = rita.page.getByRole('dialog', { name: 'Fill from scan results' });
    await expect(scan.getByRole('button', { name: /Monday parcel count/ })).toBeVisible();
    await shot(rita.page, 'scan-results-list');
    await scan.getByRole('button', { name: /Monday parcel count/ }).click();
    await expect(scan.getByRole('button', { name: 'Add to the form' })).toBeEnabled();
    await shot(rita.page, 'scan-results-preview');
    await scan.getByRole('button', { name: 'Add to the form' }).click();
    await expect(scan).toBeHidden();
    await shot(rita.page, 'delivery-new-filled');
    await visit(rita.page, `/deliveries/${data.unmatchedDeliveryId}`, /DL-\d+/, 'delivery-unmatched');
    await rita.page.getByRole('button', { name: 'Match', exact: true }).click();
    await dialogShot(rita.page, /^Match line/, 'delivery-match');
    await rita.context.close();

    // A new part filled from a store lookup (nothing is saved). There is no lookup provider here: the browser is told
    // there is one, and its answer is given here.
    const olga = await open('olga', '/parts');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-request-id', 'access-control-allow-methods': 'GET' };
    await olga.context.route(`${API_URL}/api/v1/meta`, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json() as object), lookupEnabled: true } });
    });
    await olga.context.route(`${API_URL}/api/v1/lookup?**`, (route) => route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: cors })
      : route.fulfill({
        headers: cors,
        json: {
          name: 'Flanged bearing 8 mm', vendorId: null, vendorName: 'Acme Fasteners', sku: 'AF-BRG-8F',
          unitPrice: { amount: '1.80', currency: 'USD' }, url: 'https://acme.example.org/bearings/fb-8', inStock: true, fetchedAt: null, stale: false,
        },
      }));
    await olga.page.goto('/parts/new');
    const creating = olga.page.getByRole('dialog', { name: 'New part' });
    await creating.getByRole('textbox', { name: 'Look up a product' }).fill('4006381333931');
    await creating.getByRole('button', { name: 'Look up' }).click();
    const supplierPart = creating.getByRole('group', { name: 'Supplier part' });
    await expect(supplierPart.getByLabel('SKU')).toHaveValue('AF-BRG-8F');
    await expect(supplierPart.getByRole('combobox', { name: /^Supplier/ })).toHaveValue('Acme Fasteners');
    await shot(olga.page, 'part-new-lookup');
    // The dialog's body scrolls: the top and the end.
    await supplierPart.getByLabel('Description').scrollIntoViewIfNeeded();
    await shot(olga.page, 'part-new-lookup-end');
    await olga.context.close();

    const outsider = await open('peter', '/batches');
    await expect(outsider.page.getByRole('heading', { name: 'No access to purchasing' })).toBeVisible();
    await shot(outsider.page, 'no-purchasing-access');
    await outsider.context.close();
    await request.dispose();
  });
}
