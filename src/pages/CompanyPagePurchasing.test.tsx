import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, me, meAnswer, renderWithApi, renderWithHub, type Routes as ApiRoutes } from '../test/fakeApi';
import { CompanyPage } from './CompanyPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

const at = '2026-01-01T00:00:00Z';
const company = (over = {}) => ({
  id: 'c1', version: 3, name: 'Acme', aliases: [], website: null, description: '', defaultCurrency: 'USD',
  isSupplier: true, isManufacturer: false, createdAt: at, updatedAt: at, ...over,
});
const vendor = (over = {}) => ({
  id: 'v1', version: 2, name: 'Acme', aliases: [], defaultCurrency: 'USD', website: '', notes: 'Pay by card', active: true, partbookCompanyId: 'c1', createdAt: at, updatedAt: at, ...over,
});
const order = (number: number, over = {}) => ({
  id: `o${number}`, number, vendorId: 'v1', vendorName: 'Acme', currency: 'TWD', status: 'placed', owners: [], buyers: [], externalOrderNo: '', placedAt: null, expectedDeliveryDate: '',
  lineCount: 3, teamIds: ['t1'], netBase: '1234', provisional: false, incomplete: [], receivingState: 'none', accountingState: 'final', completed: false, restricted: false,
  createdAt: at, version: 1, ...over,
});

const base: ApiRoutes = {
  'partbook GET /me': meAnswer(),
  'procurementHub GET /me': me(),
  'GET /companies/c1': company(),
  'GET /manufacturer-parts': { items: [], nextCursor: null },
  'GET /supplier-parts': { items: [], nextCursor: null },
  'GET /meta': { build: {}, baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], lookupEnabled: false, emailEnabled: false },
  'GET /vendors': { items: [vendor()] },
  'GET /vendor-orders': { items: [order(1)], nextCursor: null },
};

const ui = (
  <MemoryRouter initialEntries={['/companies/c1']}>
    <Routes><Route path="/companies/:id" element={<CompanyPage />} /></Routes>
  </MemoryRouter>
);
const page = (extra: ApiRoutes = {}) => renderWithHub(ui, { ...base, ...extra });
const purchaser = () => me({ isPurchaser: true });
const settled = async (qc: { isFetching: () => number }) => {
  await screen.findByRole('heading', { name: 'Acme', level: 1 });
  await waitFor(() => expect(qc.isFetching()).toBe(0));
};

describe('CompanyPage purchasing sections', () => {
  it('shows the status, notes and orders of the linked vendor, inactive ones included', async () => {
    const { calls } = page({ 'procurementHub GET /me': purchaser(), 'GET /vendors': { items: [vendor({ id: 'v0', partbookCompanyId: null }), vendor({ active: false })] } });
    expect(await screen.findByText('Purchasing status')).toBeTruthy();
    expect(screen.getByText('Purchasing notes')).toBeTruthy();
    expect(screen.getByText('Pay by card')).toBeTruthy();
    expect(screen.getByText('Inactive')).toBeTruthy();
    expect((await screen.findByRole('link', { name: 'VO-1' })).getAttribute('href')).toBe('/vendor-orders/o1');
    expect(screen.queryByText(/Only orders with lines of your teams/)).toBeNull();
    expect(calls.find((c) => c.path === '/vendors')!.query.get('includeInactive')).toBe('true');
    expect(calls.find((c) => c.path === '/vendor-orders')!.query.get('vendorId')).toBe('v1');
  });

  it('tells a plain member that the orders and amounts are limited, and offers no edit', async () => {
    page({ 'GET /vendor-orders': { items: [order(1, { restricted: true, lineCount: 1 })], nextCursor: null } });
    expect(await screen.findByRole('link', { name: 'VO-1' })).toBeTruthy();
    expect(screen.getByText(/Only orders with lines of your teams/)).toBeTruthy();
    expect(screen.getByText('Lines visible: 1')).toBeTruthy();
    expect(screen.queryByText(/1,234/)).toBeNull();
    // The company's own Edit needs the catalog's write role, which this user lacks.
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit purchasing settings' })).toBeNull();
  });

  it('edits only the purchasing fields of a linked vendor, sending every field', async () => {
    const own = vendor({ aliases: ['ACME'], website: 'https://acme.example.org' });
    const { calls } = page({ 'procurementHub GET /me': purchaser(), 'GET /vendors': { items: [own] }, 'PUT /vendors/v1': own });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit purchasing settings' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Purchasing settings' })).toBeTruthy();
    expect(within(dialog).queryByLabelText(/^Name/)).toBeNull();
    expect(within(dialog).queryByLabelText(/^Website/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Notes/), { target: { value: 'Ask for Kim' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      name: 'Acme', aliases: ['ACME'], defaultCurrency: 'USD', website: 'https://acme.example.org', notes: 'Ask for Kim', active: true, partbookCompanyId: 'c1',
    }));
  });

  it('lets a vendor editor make a vendor of a supplier', async () => {
    let made = false;
    const { calls } = page({
      'procurementHub GET /me': me({ isSystemAdmin: true }),
      'GET /meta': { ...(base['GET /meta'] as object), partbookEnabled: true },
      'GET /vendors': () => ({ items: made ? [vendor()] : [] }),
      'POST /vendors/import-from-partbook': () => { made = true; return vendor(); },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Use for purchasing' }));
    expect(await screen.findByRole('heading', { name: 'Vendor orders' })).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ partbookCompanyId: 'c1' });
  });

  it('says why a vendor could not be made', async () => {
    page({
      'procurementHub GET /me': purchaser(),
      'GET /meta': { ...(base['GET /meta'] as object), partbookEnabled: true },
      'GET /vendors': { items: [] },
      'POST /vendors/import-from-partbook': apiError(422, 'vendor_name_taken'),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Use for purchasing' }));
    expect(await screen.findByText('A vendor with this name or alias already exists.')).toBeTruthy();
  });

  it('offers no vendor when purchasing is not connected to the companies', async () => {
    const { qc } = page({ 'procurementHub GET /me': purchaser(), 'GET /vendors': { items: [] } });
    await settled(qc);
    expect(screen.queryByRole('button', { name: 'Use for purchasing' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Vendor orders' })).toBeNull();
  });

  it.each([
    ['a plain member, no vendor', { 'GET /vendors': { items: [] } }],
    ['a purchaser, a company that is not a supplier', { 'procurementHub GET /me': purchaser(), 'GET /vendors': { items: [] }, 'GET /companies/c1': company({ isSupplier: false, isManufacturer: true }) }],
  ])('shows nothing for %s', async (_, extra) => {
    const { qc } = page(extra);
    await settled(qc);
    expect(screen.queryByRole('button', { name: 'Use for purchasing' })).toBeNull();
    expect(screen.queryByText('Purchasing status')).toBeNull();
  });

  it('hides the sections, asking for nothing more, when purchasing denies the user', async () => {
    const { calls, qc } = page({ 'procurementHub GET /me': apiError(403, 'missing_role') });
    await settled(qc);
    expect(screen.queryByText('Purchasing status')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Supplier parts' })).toBeTruthy();
    expect(calls.filter((c) => c.service === 'procurementHub').map((c) => c.path)).toEqual(['/me']);
  });

  it('sends no purchasing request when it is not configured', async () => {
    const { calls, qc } = renderWithApi(ui, base);
    await settled(qc);
    expect(screen.queryByText('Purchasing status')).toBeNull();
    expect(calls.some((c) => ['/vendors', '/vendor-orders', '/meta'].includes(c.path) || c.service === 'procurementHub')).toBe(false);
  });

  it('pages the orders by cursor', async () => {
    page({ 'GET /vendor-orders': (_b: unknown, url: URL) => (url.searchParams.get('cursor') ? { items: [order(2)], nextCursor: null } : { items: [order(1)], nextCursor: 'n1' }) });
    await screen.findByRole('link', { name: 'VO-1' });
    const next = screen.getAllByRole('button', { name: 'Next page' }).find((b) => !(b as HTMLButtonElement).disabled)!;
    fireEvent.click(next);
    expect(await screen.findByRole('link', { name: 'VO-2' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'VO-1' })).toBeNull();
  });

  it.each([['vendor list', '/vendors'], ['order list', '/vendor-orders']])('shows a failed %s with a retry', async (_, path) => {
    let fail = true;
    page({ [`GET ${path}`]: () => (fail ? apiError(503, 'unavailable') : base[`GET ${path}`]) });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByRole('link', { name: 'VO-1' })).toBeTruthy();
  });
});
