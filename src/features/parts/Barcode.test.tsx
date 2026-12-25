import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Part, SupplierPart } from '../../api/partbook/generated/model';
import i18n from '../../i18n';
import { CompanyPage } from '../../pages/CompanyPage';
import { PartPage } from '../../pages/PartPage';
import { apiError, meAnswer, renderWithApi, type Routes as ApiRoutes } from '../../test/fakeApi';
import { PART_FILE } from './partFile.fixture';
import { ManufacturerPartsSection, SupplierPartsSection } from './PartLinks';

vi.mock('../../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(async () => {
  await i18n.changeLanguage('en');
  await import('./SuggestLinkForm');
});
afterEach(() => vi.unstubAllGlobals());

const FIELD = 'Barcode (UPC or EAN)';
const at = '2026-01-01T00:00:00Z';
const company = { id: 'c1', version: 1, name: 'Acme', aliases: [], website: null, description: '', defaultCurrency: null, isSupplier: true, isManufacturer: true, createdAt: at, updatedAt: at, managedBy: null };
const part = { id: 'p1', unit: null } as Part;
const stored = (over: Partial<SupplierPart> = {}) => ({
  id: 's1', version: 1, partId: 'p1', companyId: 'c1', manufacturerPartId: null, sku: 'S-1', url: null, packQuantity: '1', packUnit: null, description: '',
  status: 'active', createdAt: at, updatedAt: at, managedBy: null, ...over,
});
const base: ApiRoutes = {
  'GET /me': meAnswer({ isMaintainer: true }),
  'GET /units': { items: [] },
  'GET /companies': { items: [company], nextCursor: null },
  'GET /companies/c1': company,
  'GET /parts/p1/manufacturer-parts': { items: [] },
};

const input = (scope: HTMLElement) => within(scope).getByLabelText(FIELD) as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const save = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

const sections = (rows: object[], routes: ApiRoutes = {}) => renderWithApi(
  <MemoryRouter><ManufacturerPartsSection part={part} /><SupplierPartsSection part={part} /></MemoryRouter>,
  { ...base, 'GET /parts/p1/supplier-parts': { items: rows }, ...routes },
);

async function edit(row: object, routes: ApiRoutes = {}) {
  const api = sections([row], { 'PATCH /supplier-parts/s1': (body: object) => ({ ...row, ...body, version: 2 }), ...routes });
  const table = await screen.findByRole('table', { name: 'Supplier parts' });
  fireEvent.click(await within(table).findByRole('button', { name: /actions|more/i }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit supplier part' });
  const patches = () => api.calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
  return { ...api, dialog, patches };
}

async function add(routes: ApiRoutes = {}) {
  const api = sections([], { 'POST /parts/p1/supplier-parts': (body: object) => stored(body), ...routes });
  fireEvent.click(await screen.findByRole('button', { name: 'Add supplier part' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add supplier part' });
  fireEvent.click(within(dialog).getByRole('combobox', { name: /^Supplier/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Acme' }));
  await waitFor(() => expect((within(dialog).getByRole('combobox', { name: /^Supplier/ }) as HTMLInputElement).value).toBe('Acme'));
  type(within(dialog).getByLabelText('SKU'), 'S-1');
  const posted = () => api.calls.filter((c) => c.method === 'POST').map((c) => c.body as Record<string, unknown>);
  return { ...api, dialog, posted };
}

describe('the barcode in the supplier part dialog', () => {
  it('leaves it out of a create when none is given', async () => {
    const { dialog, posted } = await add();
    type(input(dialog), '   ');
    save(dialog);
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]).not.toHaveProperty('gtin');
  });

  it('sends it without its grouping, keeping leading zeros', async () => {
    const { dialog, posted } = await add();
    expect(input(dialog).getAttribute('inputmode')).toBe('numeric');
    type(input(dialog), ' 0 12345-67890 5 ');
    save(dialog);
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.gtin).toBe('012345678905');
  });

  it.each([
    ['12345', 'A barcode has 8, 12, 13 or 14 digits.'],
    ['01234567890A', 'A barcode has digits only.'],
    ['000000000000', 'A barcode cannot be all zeros.'],
    ['012345678900', 'The check digit does not match, check for a typo.'],
  ])('refuses %s before sending', async (value, message) => {
    const { dialog, posted } = await add();
    type(input(dialog), value);
    save(dialog);
    await within(dialog).findByText(message);
    expect(input(dialog).getAttribute('aria-invalid')).toBe('true');
    expect(posted()).toHaveLength(0);
  });

  it('does not save on the Enter a scanner types', async () => {
    const { dialog } = await add();
    // fireEvent answers false when the default (submitting the form) was prevented.
    expect(fireEvent.keyDown(input(dialog), { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(input(dialog), { key: '1' })).toBe(true);
  });

  it('puts a server error on the field', async () => {
    const { dialog } = await add({ 'POST /parts/p1/supplier-parts': apiError(400, 'invalid_request', { fields: [{ field: 'gtin', code: 'invalid', message: 'server text' }] }) });
    type(input(dialog), '96385074');
    save(dialog);
    await within(dialog).findByText('This value is not valid.', { selector: '[data-part="error-text"]' });
    expect(input(dialog).getAttribute('aria-invalid')).toBe('true');
    expect(input(dialog).value).toBe('96385074');
  });

  it('patches a new barcode', async () => {
    const { dialog, patches } = await edit(stored({ gtin: null }));
    type(input(dialog), '4006381333931');
    save(dialog);
    await waitFor(() => expect(patches()).toEqual([{ gtin: '4006381333931' }]));
  });

  it('clears it with null', async () => {
    const { dialog, patches } = await edit(stored({ gtin: '012345678905' }));
    expect(input(dialog).value).toBe('012345678905');
    type(input(dialog), '');
    save(dialog);
    await waitFor(() => expect(patches()).toEqual([{ gtin: null }]));
  });

  it.each([['unchanged', stored({ gtin: '012345678905' })], ['from a server older than the field', stored()]])('does not patch a barcode %s', async (_, row) => {
    const { dialog, patches } = await edit(row);
    type(within(dialog).getByLabelText('SKU'), 'S-2');
    save(dialog);
    await waitFor(() => expect(patches()).toEqual([{ sku: 'S-2' }]));
  });
});

describe('the barcode of a supplier part created with its manufacturer part', () => {
  async function paired(routes: ApiRoutes = {}) {
    const api = sections([], { 'POST /parts/p1/manufacturer-parts': (body: object) => ({ id: 'm1', version: 1, ...body, supplierPart: stored() }), ...routes });
    fireEvent.click(await screen.findByRole('button', { name: 'Add manufacturer part' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add manufacturer part' });
    fireEvent.click(within(dialog).getByRole('combobox', { name: /^Manufacturer/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Acme' }));
    type(within(dialog).getByLabelText(/^MPN/), 'X-1');
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Also add it as a supplier part' }));
    const section = await within(dialog).findByRole('group', { name: 'Supplier part' });
    return { ...api, dialog, section };
  }

  it('is sent with the supplier part', async () => {
    const { dialog, section, calls } = await paired();
    type(input(section), '9638 5074');
    save(dialog);
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ supplierPart: { gtin: '96385074' } }));
  });

  it('gets the server error of supplierPart.gtin', async () => {
    const { dialog, section } = await paired({ 'POST /parts/p1/manufacturer-parts': apiError(400, 'invalid_request', { fields: [{ field: 'supplierPart.gtin', code: 'invalid', message: 'server text' }] }) });
    type(input(section), '96385074');
    save(dialog);
    await within(section).findByText('This value is not valid.', { selector: '[data-part="error-text"]' });
    expect(input(section).getAttribute('aria-invalid')).toBe('true');
  });
});

describe('the barcode in the tables', () => {
  it('is under the SKU of the part page, only where there is one', async () => {
    sections([stored({ gtin: '012345678905' }), stored({ id: 's2', sku: 'S-2', gtin: null }), stored({ id: 's3', sku: null, url: 'https://shop.example.org', gtin: '96385074' })]);
    const table = await screen.findByRole('table', { name: 'Supplier parts' });
    const rows = (await within(table).findAllByRole('row')).slice(1);
    expect(rows[0]!.textContent).toContain('S-1Barcode 012345678905');
    expect(rows[1]!.textContent).not.toContain('Barcode');
    expect(rows[2]!.textContent).toContain('Barcode 96385074');
  });

  it('is under the SKU of the company page', async () => {
    renderWithApi(
      <MemoryRouter initialEntries={['/companies/c1']}><Routes><Route path="/companies/:id" element={<CompanyPage />} /></Routes></MemoryRouter>,
      {
        ...base,
        'GET /manufacturer-parts': { items: [], nextCursor: null },
        'GET /supplier-parts': { items: [{ ...stored({ gtin: '4006381333931' }), part: { id: 'p1', name: 'Bolt' } }], nextCursor: null },
      },
    );
    const table = await screen.findByRole('table', { name: 'Supplier parts' });
    await waitFor(() => expect(table.textContent).toContain('S-1Barcode 4006381333931'));
  });
});

describe('Suggest a change to a supplier part with a barcode', () => {
  const managed = (key: string) => ({ source: 'sample', key, path: 'parts/bracket.yaml' });
  const source = { ...company, managedBy: { source: 'sample', key: 'acme', path: 'companies/acme.yaml' } };

  async function suggest(fileBarcode: string, rowBarcode: string) {
    const file = PART_FILE.replace('    packQuantity: 100\n', `    gtin: ${fileBarcode}\n    packQuantity: 100\n`);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => Promise.resolve(new Response(file))));
    renderWithApi(
      <MemoryRouter initialEntries={['/parts/p1']}><Routes><Route path="/parts/:id" element={<PartPage />} /></Routes></MemoryRouter>,
      {
        ...base,
        'GET /parts/p1': {
          id: 'p1', version: 2, name: 'Bracket', description: '', categoryId: 'a', unit: null, trackingMode: 'quantity', isTemplate: false, variantOfId: null, variantParameters: [],
          isVirtual: false, isPurchaseable: true, isAssembly: false, status: 'active', parameters: [], effectiveParameters: [], missingParameters: [],
          createdAt: at, updatedAt: at, managedBy: null,
        },
        'GET /external-sources/sample': { name: 'sample', url: 'https://github.com/example-org/parts/blob/main', version: 1 },
        'GET /categories': { items: [] },
        'GET /parameter-templates': { items: [] },
        'GET /companies': { items: [source], nextCursor: null },
        'GET /companies/c1': source,
        'GET /parts/p1/manufacturer-parts': { items: [{ id: 'm1', version: 1, partId: 'p1', companyId: 'c1', mpn: '0805', url: null, description: '', status: 'active', managedBy: managed('bracket-m3-acme') }] },
        'GET /parts/p1/supplier-parts': { items: [stored({ sku: '311-10K', packQuantity: '100', manufacturerPartId: 'm1', gtin: rowBarcode, managedBy: managed('bracket-m3-shop') })] },
      },
    );
    const table = await screen.findByRole('table', { name: 'Supplier parts' });
    fireEvent.click(await within(table).findByRole('button', { name: /actions|more/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Suggest a change' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByLabelText(FIELD);
    return dialog;
  }

  it('is filled from the file, and an unquoted one left alone is no change', async () => {
    const dialog = await suggest('012345678905', '012345678905');
    expect(input(dialog).value).toBe('012345678905');
    expect(within(dialog).queryByText(/not live yet/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review change' }));
    expect(await within(dialog).findByText(/Nothing was changed/)).toBeTruthy();
  });

  it('counts a barcode the app does not show yet as not live', async () => {
    const dialog = await suggest('"96385074"', '012345678905');
    expect(input(dialog).value).toBe('96385074');
    expect(within(dialog).getByText(/not live yet/)).toBeTruthy();
  });
});
