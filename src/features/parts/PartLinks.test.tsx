import { toaster } from '@team6083/ui';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGetManufacturerPartQueryKey, getGetSupplierPartQueryKey } from '../../api/partbook/generated/endpoints';
import type { Part } from '../../api/partbook/generated/model';
import i18n from '../../i18n';
import { apiError, meAnswer, renderWithApi, type Routes } from '../../test/fakeApi';
import { ManufacturerPartsSection, SupplierPartsSection } from './PartLinks';

vi.mock('../../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(() => i18n.changeLanguage('en'));

const part = { id: 'p1', unit: 'm' } as Part;
const company = (id: string, name: string, isSupplier: boolean) => ({ id, version: 1, name, aliases: [], website: null, description: '', defaultCurrency: null, isSupplier, isManufacturer: true });
const both = company('c1', 'Acme', true);
const maker = company('c2', 'Globex', false);
const CHECKBOX = 'Also add it as a supplier part';

/** The part's two sections over an API that keeps what is created; `post` overrides the answer of the create. */
async function openDialog(post?: unknown, routes: Routes = {}) {
  const mparts: object[] = [];
  const sparts: object[] = [];
  const api = renderWithApi(
    <MemoryRouter><ManufacturerPartsSection part={part} /><SupplierPartsSection part={part} /></MemoryRouter>,
    {
      'GET /me': meAnswer({ isMaintainer: true }),
      'GET /units': { items: [{ symbol: 'm', category: 'length', aliases: [], isBase: true }, { symbol: 'mm', category: 'length', aliases: [], isBase: false }] },
      'GET /companies': { items: [both, maker], nextCursor: null },
      'GET /companies/c1': both,
      'GET /companies/c2': maker,
      'GET /parts/p1/manufacturer-parts': () => ({ items: [...mparts] }),
      'GET /parts/p1/supplier-parts': () => ({ items: [...sparts] }),
      'POST /parts/p1/manufacturer-parts': post ?? ((body: unknown) => {
        const { supplierPart, ...m } = body as { supplierPart?: object; companyId: string };
        const created = { id: 'm1', version: 1, partId: 'p1', url: null, description: '', status: 'active', ...m };
        mparts.push(created);
        if (!supplierPart) return created;
        const s = { id: 's1', version: 1, partId: 'p1', companyId: m.companyId, manufacturerPartId: 'm1', packQuantity: '1', packUnit: null, description: '', status: 'active', ...supplierPart };
        sparts.push(s);
        return { ...created, supplierPart: s };
      }),
      ...routes,
    },
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Add manufacturer part' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add manufacturer part' });
  const posted = () => api.calls.filter((c) => c.method === 'POST');
  return { ...api, dialog, posted };
}

type Scope = ReturnType<typeof within>;
const input = (scope: HTMLElement | Scope, label: RegExp) => (scope instanceof HTMLElement ? within(scope) : scope).getByLabelText(label) as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const save = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

async function choose(dialog: HTMLElement, name: string) {
  fireEvent.click(within(dialog).getByRole('combobox', { name: /^Manufacturer/ }));
  fireEvent.click(await screen.findByRole('option', { name }));
  await waitFor(() => expect((within(dialog).getByRole('combobox', { name: /^Manufacturer/ }) as HTMLInputElement).value).toBe(name));
}

/** Chooses the company that is both, types an MPN and ticks the box; returns the section's scope. */
async function openSection(dialog: HTMLElement) {
  await choose(dialog, 'Acme');
  type(input(dialog, /^MPN/), 'X-1');
  fireEvent.click(await within(dialog).findByRole('checkbox', { name: CHECKBOX }));
  return within(await within(dialog).findByRole('group', { name: 'Supplier part' }));
}

describe('a manufacturer part with its supplier part', () => {
  it('offers the box, off, only for a company that is also a supplier, and sends no supplierPart without it', async () => {
    const { dialog, posted } = await openDialog();
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    await choose(dialog, 'Globex');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    await choose(dialog, 'Acme');
    expect((await within(dialog).findByRole('checkbox', { name: CHECKBOX }) as HTMLInputElement).checked).toBe(false);
    type(input(dialog, /^MPN/), 'X-1');
    save(dialog);
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.body).toEqual({ companyId: 'c1', mpn: 'X-1', url: null });
  });

  it('creates both, shows both rows, and caches each without the other', async () => {
    const { dialog, posted, qc } = await openDialog();
    const section = await openSection(dialog);
    type(input(section, /^Pack quantity/), '100');
    save(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posted()[0]!.body).toEqual({ companyId: 'c1', mpn: 'X-1', url: null, supplierPart: { sku: 'X-1', url: null, packQuantity: '100', packUnit: null } });
    await within(screen.getByRole('region', { name: 'Manufacturer parts' })).findByText('X-1');
    await within(screen.getByRole('region', { name: 'Supplier parts' })).findByText('100 m');
    expect(qc.getQueryData(getGetManufacturerPartQueryKey('m1'))).not.toHaveProperty('supplierPart');
    expect(qc.getQueryData(getGetSupplierPartQueryKey('s1'))).toMatchObject({ sku: 'X-1' });
  });

  it('prefills SKU and link until they are edited, and keeps what was typed through unticking', async () => {
    const { dialog } = await openDialog();
    let section = await openSection(dialog);
    const url = () => input(dialog.querySelectorAll('input[inputmode="url"]').length > 1 ? section : within(dialog), /^Link/);
    expect(input(section, /^SKU/).value).toBe('X-1');
    const [makerUrl] = within(dialog).getAllByLabelText(/^Link/);
    type(makerUrl!, 'https://maker.example.org/x');
    type(input(dialog, /^MPN/), 'X-2');
    await waitFor(() => expect(url().value).toBe('https://maker.example.org/x'));
    expect(input(section, /^SKU/).value).toBe('X-2');
    type(input(section, /^SKU/), 'SHOP-9');
    type(input(dialog, /^MPN/), 'X-3');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: CHECKBOX }));
    await waitFor(() => expect(within(dialog).queryByRole('group', { name: 'Supplier part' })).toBeNull());
    fireEvent.click(within(dialog).getByRole('checkbox', { name: CHECKBOX }));
    section = within(await within(dialog).findByRole('group', { name: 'Supplier part' }));
    expect(input(section, /^SKU/).value).toBe('SHOP-9');
    expect(url().value).toBe('https://maker.example.org/x');
  });

  it('drops the section when the company changes to one that is not a supplier', async () => {
    const { dialog, posted } = await openDialog();
    await openSection(dialog);
    await choose(dialog, 'Globex');
    await waitFor(() => expect(within(dialog).queryByRole('group', { name: 'Supplier part' })).toBeNull());
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    save(dialog);
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.body).toEqual({ companyId: 'c2', mpn: 'X-1', url: null });
  });

  it('does not save with the box on while a newly chosen company is still loading', async () => {
    let answer: (c: unknown) => void = () => undefined;
    const other = company('c3', 'Initech', true);
    const { dialog, posted } = await openDialog(undefined, {
      'GET /companies': { items: [both, maker, other], nextCursor: null },
      'GET /companies/c3': () => new Promise((resolve) => { answer = resolve; }),
    });
    await openSection(dialog);
    await choose(dialog, 'Initech');
    const button = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(true));
    answer(other);
    await waitFor(() => expect(button.disabled).toBe(false));
    save(dialog);
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.body).toMatchObject({ companyId: 'c3', supplierPart: { sku: 'X-1' } });
  });

  it('blocks on an invalid field of the section, but not once the box is off', async () => {
    const { dialog, posted } = await openDialog();
    const section = await openSection(dialog);
    type(input(section, /^SKU/), '');
    type(input(section, /^Pack quantity/), '0');
    save(dialog);
    expect(await section.findByText('Give an SKU or a link.')).toBeTruthy();
    expect(section.getByText(/Enter a number above 0/)).toBeTruthy();
    expect(posted()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: CHECKBOX }));
    await waitFor(() => expect(within(dialog).queryByRole('group', { name: 'Supplier part' })).toBeNull());
    save(dialog);
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.body).not.toHaveProperty('supplierPart');
  });

  const fields = (...names: string[]) => ({ fields: names.map((field) => ({ field, code: 'invalid', message: 'server text' })) });
  it.each([
    ['supplierPart.sku', apiError(400, 'invalid_request', fields('supplierPart.sku')), /^SKU/, 'This value is not valid.'],
    ['supplierPart.url', apiError(400, 'invalid_request', fields('supplierPart.url')), /^Link/, 'This value is not valid.'],
    ['supplierPart.packQuantity', apiError(400, 'invalid_request', fields('supplierPart.packQuantity')), /^Pack quantity/, 'This value is not valid.'],
    ['supplierPart.description', apiError(400, 'invalid_request', fields('supplierPart.description')), /^Description/, 'This value is not valid.'],
    ['a duplicate SKU', apiError(409, 'duplicate', fields('companyId', 'supplierPart.sku')), /^SKU/, 'This company already has an active supplier part with the SKU “X-1”.'],
    ['an unknown unit', apiError(400, 'unknown_unit', fields('supplierPart.packUnit')), /^Pack unit/, 'This unit is not known.'],
    ['an incompatible unit', apiError(400, 'incompatible_unit', fields('supplierPart.packUnit')), /^Pack unit/, /This unit does not fit here/],
  ])('puts the error of %s on its field and keeps the input', async (_, answer, label, message) => {
    const { dialog } = await openDialog(answer);
    const section = await openSection(dialog);
    save(dialog);
    await section.findByText(message, { selector: '[data-part="error-text"]' });
    expect(input(section, label).getAttribute('aria-invalid')).toBe('true');
    expect(input(section, /^SKU/).value).toBe('X-1');
    expect(input(dialog, /^MPN/).value).toBe('X-1');
    expect(within(dialog).getByRole('alert')).toBeTruthy();
  });

  it('puts a companyId error on the company field and lists what has no field', async () => {
    const { dialog } = await openDialog(apiError(400, 'invalid_request', fields('companyId', 'supplierPart.manufacturerPartId')));
    await openSection(dialog);
    save(dialog);
    const alert = await within(dialog).findByRole('alert');
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: /^Manufacturer/ }).getAttribute('aria-invalid')).toBe('true'));
    expect(alert.textContent).toContain('supplierPart.manufacturerPartId');
    expect(alert.textContent).not.toContain('companyId');
  });
});

describe('the description of a manufacturer or supplier part', () => {
  const link = { version: 1, partId: 'p1', companyId: 'c1', url: null, status: 'active' };
  const managedBy = { source: 'lib', key: 'acme', path: 'parts/wire.yaml' };
  const supplier = { ...link, manufacturerPartId: null, packQuantity: '1', packUnit: null };

  /** For a user who may not write. */
  function show() {
    renderWithApi(
      <MemoryRouter><ManufacturerPartsSection part={part} /><SupplierPartsSection part={part} /></MemoryRouter>,
      {
        'GET /me': meAnswer(),
        'GET /companies/c1': both,
        'GET /external-sources/lib': { name: 'lib', url: null, version: 1 },
        'GET /parts/p1/manufacturer-parts': { items: [
          { ...link, id: 'm1', mpn: 'X-1', description: 'Old stock\nAsk first', managedBy },
          { ...link, id: 'm2', mpn: 'X-2', description: '  ' },
        ] },
        'GET /parts/p1/supplier-parts': { items: [
          { ...supplier, id: 's1', sku: 'S-1', description: 'Bulk box', managedBy },
          { ...supplier, id: 's2', sku: 'S-2', description: '' },
          { ...supplier, id: 's3', sku: null, url: 'https://shop.example.org/w', description: 'By the metre' },
        ] },
      },
    );
  }

  it('has a button only where there is a note, also on managed rows for a read-only user', async () => {
    show();
    expect(await screen.findByRole('button', { name: 'Description: X-1' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Description: S-1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Description: https://shop.example.org/w' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Description/ })).toHaveLength(3);
    expect(screen.queryByText('Bulk box')).toBeNull();
  });

  it('shows the text on a click, keeping its line breaks', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Description: X-1' }));
    const tip = await screen.findByRole('dialog', { name: 'Description: X-1' });
    expect(tip.textContent).toBe('Old stock\nAsk first');
  });
});

describe('copying a SKU or part number', () => {
  const link = { version: 1, partId: 'p1', companyId: 'c1', url: null, description: '', status: 'active' };
  const supplier = { ...link, manufacturerPartId: null, packQuantity: '1', packUnit: null };
  const writeText = vi.fn();
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => vi.restoreAllMocks());

  const show = () => renderWithApi(
    <MemoryRouter><ManufacturerPartsSection part={part} /><SupplierPartsSection part={part} /></MemoryRouter>,
    {
      'GET /me': meAnswer(),
      'GET /companies/c1': both,
      'GET /parts/p1/manufacturer-parts': { items: [{ ...link, id: 'm1', mpn: 'X-1' }] },
      'GET /parts/p1/supplier-parts': { items: [
        { ...supplier, id: 's1', sku: 'S-1', gtin: '4006381333931', manufacturerPartId: 'm1' },
        { ...supplier, id: 's2', sku: null, manufacturerPartId: 'gone' },
      ] },
    },
  );

  it('copies exactly the SKU, not the barcode under it, and the part number', async () => {
    const success = vi.spyOn(toaster, 'success');
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy S-1' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith({ title: 'Copied.' }));
    expect(writeText.mock.calls).toEqual([['S-1']]);
    // The manufacturer part's own row and the supplier part that names it.
    const mpn = await screen.findAllByRole('button', { name: 'Copy X-1' });
    expect(mpn).toHaveLength(2);
    fireEvent.click(mpn[1]!);
    expect(writeText).toHaveBeenLastCalledWith('X-1');
  });

  it('has no button for a missing SKU or for the id shown in place of a part number', async () => {
    show();
    await screen.findByText('gone');
    await screen.findByRole('button', { name: 'Copy S-1' });
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Copy / }).map((b) => b.getAttribute('aria-label')).sort()).toEqual(['Copy S-1', 'Copy X-1', 'Copy X-1']));
  });

  it.each([
    ['refuses', () => writeText.mockRejectedValue(new Error('denied'))],
    ['is missing', () => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })],
  ])('asks to copy by hand when the clipboard %s', async (_, broken) => {
    broken();
    const error = vi.spyOn(toaster, 'error');
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy S-1' }));
    await waitFor(() => expect(error).toHaveBeenCalledWith({ title: 'Could not copy. Select the text and copy it by hand.' }));
  });
});
