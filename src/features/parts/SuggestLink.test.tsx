import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { PartPage } from '../../pages/PartPage';
import { meAnswer, renderWithApi } from '../../test/fakeApi';
import { PART_FILE } from './partFile.fixture';

vi.mock('../../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(async () => {
  await i18n.changeLanguage('en');
  await import('./SuggestLinkForm');
});

const at = '2026-01-01T00:00:00Z';
const path = 'parts/bracket.yaml';
const own = (key: string) => ({ source: 'sample', key, path });
const company = (id: string, name: string, key: string | null, isManufacturer: boolean, isSupplier: boolean) => ({
  id, name, website: null, description: '', isManufacturer, isSupplier, aliases: [], defaultCurrency: null, version: 1, createdAt: at, updatedAt: at,
  managedBy: key ? { source: 'sample', key, path: `companies/${key}.yaml` } : null,
});
const companies = [
  company('c1', 'Acme Works', 'acme', true, true), company('c2', 'Maker Only', 'maker', true, false),
  company('c3', 'Shop Only', 'shop', false, true), company('c4', 'Of Elsewhere', null, true, true),
];
// The part is managed here, its rows are not: each record is judged on its own.
const part = {
  id: 'p1', version: 2, name: 'Bracket', description: '', categoryId: 'a', unit: null, trackingMode: 'quantity', isTemplate: false,
  variantOfId: null, variantParameters: [], isVirtual: false, isPurchaseable: true, isAssembly: false, status: 'active',
  parameters: [], effectiveParameters: [], missingParameters: [], createdAt: at, updatedAt: at, managedBy: null,
};
const row = { partId: 'p1', status: 'active', description: '', version: 1, createdAt: at, updatedAt: at };
const routes = {
  'GET /me': meAnswer({ isMaintainer: true }),
  'GET /parts/p1': part,
  'GET /external-sources/sample': { name: 'sample', url: 'https://github.com/example-org/parts/blob/main', version: 1 },
  'GET /categories': { items: [] },
  'GET /parameter-templates': { items: [] },
  'GET /units': { items: [{ symbol: 'm', category: 'length', aliases: [], isBase: true }] },
  'GET /companies': { items: companies, nextCursor: null },
  ...Object.fromEntries(companies.map((c) => [`GET /companies/${c.id}`, c])),
  'GET /parts/p1/manufacturer-parts': { items: [{ ...row, id: 'm1', companyId: 'c1', mpn: '0805', url: 'https://acme.example.com/bracket?size=m3#drawing', managedBy: own('bracket-m3-acme') }] },
  'GET /parts/p1/supplier-parts': {
    items: [
      { ...row, id: 's1', companyId: 'c1', manufacturerPartId: 'm1', sku: '311-10K', url: null, packQuantity: '100', packUnit: null, managedBy: own('bracket-m3-shop') },
      { ...row, id: 's2', companyId: 'c3', manufacturerPartId: null, sku: 'HERE', url: null, packQuantity: '1', packUnit: null, managedBy: null },
    ],
  },
};

const sourceFetch = vi.fn<typeof fetch>();
const writeText = vi.fn<(text: string) => Promise<void>>();
const answer = (content: string) => () => Promise.resolve(new Response(content));

beforeEach(() => {
  sourceFetch.mockReset().mockImplementation(answer(PART_FILE));
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', sourceFetch);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const page = (over: Record<string, unknown> = {}) => renderWithApi(
  <MemoryRouter initialEntries={['/parts/p1']}>
    <Routes><Route path="/parts/:id" element={<PartPage />} /></Routes>
  </MemoryRouter>,
  { ...routes, ...over },
);

/** The action menu of the first row of a section. */
async function menu(section: 'Manufacturer parts' | 'Supplier parts', nth = 0) {
  const table = await screen.findByRole('table', { name: section });
  await waitFor(() => expect(within(table).getAllByRole('button', { name: /actions|more/i }).length).toBeGreaterThan(nth));
  fireEvent.click(within(table).getAllByRole('button', { name: /actions|more/i })[nth]!);
}
async function open(section: 'Manufacturer parts' | 'Supplier parts') {
  await menu(section);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Suggest a change' }));
  return within(await screen.findByRole('dialog'));
}
const review = (dialog: ReturnType<typeof within>) => fireEvent.click(dialog.getByRole('button', { name: 'Review change' }));
const field = (dialog: ReturnType<typeof within>, label: RegExp | string) => dialog.getByLabelText(label) as HTMLInputElement;
const options = (select: HTMLElement) => [...(select as HTMLSelectElement).options].map((o) => [o.value, o.textContent]);
async function written(dialog: ReturnType<typeof within>) {
  fireEvent.click(await dialog.findByRole('button', { name: '1. Copy new content' }));
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  return writeText.mock.lastCall![0];
}

describe('Suggest a change to a row', () => {
  it('changes a manufacturer part, choosing among the manufacturers of the source', async () => {
    const { calls } = page();
    const dialog = await open('Manufacturer parts');
    expect((await dialog.findByLabelText(/^MPN|part number/i) as HTMLInputElement).value).toBe('0805');
    expect(options(field(dialog, /^Manufacturer(?! part)/))).toEqual([['acme', 'Acme Works'], ['maker', 'Maker Only']]);
    expect(dialog.queryByText(/not live yet/)).toBeNull();
    review(dialog);
    expect(await dialog.findByText(/Nothing was changed/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Back' }));
    fireEvent.change(field(dialog, /^Manufacturer(?! part)/), { target: { value: 'maker' } });
    review(dialog);
    expect(await written(dialog)).toBe(PART_FILE.replace('company: acme\n    mpn', 'company: maker\n    mpn'));
    expect(dialog.getByText("git apply -- 'bracket-m3-acme.patch'")).toBeTruthy();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('changes a supplier part, choosing among the suppliers of the source and the manufacturer parts of the file', async () => {
    const { calls } = page();
    const dialog = await open('Supplier parts');
    expect((await dialog.findByLabelText('SKU') as HTMLInputElement).value).toBe('311-10K');
    expect(field(dialog, /Pack quantity/).value).toBe('100');
    expect(options(field(dialog, /^Supplier/))).toEqual([['acme', 'Acme Works'], ['shop', 'Shop Only']]);
    expect(options(field(dialog, 'Manufacturer part')).map((o) => o[0])).toEqual(['', 'bracket-m3-acme']);
    expect(dialog.queryByText(/not live yet/)).toBeNull();
    fireEvent.change(field(dialog, /Pack quantity/), { target: { value: '0' } });
    review(dialog);
    await waitFor(() => expect(field(dialog, /Pack quantity/).getAttribute('aria-invalid')).toBe('true'));
    fireEvent.change(field(dialog, /Pack quantity/), { target: { value: '50' } });
    fireEvent.change(field(dialog, 'Manufacturer part'), { target: { value: '' } });
    review(dialog);
    expect(await written(dialog)).toBe(PART_FILE.replace('    manufacturerPart: bracket-m3-acme\n', '').replace('packQuantity: 100', 'packQuantity: 50'));
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('keeps keys the app does not know, shown as they are', async () => {
    sourceFetch.mockImplementation(answer(PART_FILE.replace('    company: acme\n    manufacturerPart: bracket-m3-acme', '    company: newco\n    manufacturerPart: new-mp')));
    page();
    const dialog = await open('Supplier parts');
    await dialog.findByLabelText('SKU');
    expect(field(dialog, /^Supplier/).value).toBe('newco');
    expect(field(dialog, 'Manufacturer part').value).toBe('new-mp');
    expect(dialog.getByText(/not live yet/)).toBeTruthy();
    review(dialog);
    expect(await dialog.findByText(/Nothing was changed/)).toBeTruthy();
  });

  it('says that the file does not hold the record', async () => {
    sourceFetch.mockImplementation(answer(PART_FILE.replace('key: bracket-m3-shop', 'key: other')));
    page();
    const dialog = await open('Supplier parts');
    expect((await dialog.findByRole('alert')).textContent).toContain('does not hold this record');
  });

  it('is not offered for a row managed here, nor to someone who cannot write', async () => {
    const view = page();
    await menu('Supplier parts', 1);
    await screen.findByRole('menuitem', { name: 'Edit' });
    expect(screen.queryByRole('menuitem', { name: 'Suggest a change' })).toBeNull();
    view.unmount();
    const { qc } = page({ 'GET /me': meAnswer() });
    const table = await screen.findByRole('table', { name: 'Supplier parts' });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(within(table).queryByRole('button', { name: /actions|more/i })).toBeNull();
  });
});
