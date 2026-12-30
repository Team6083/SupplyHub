import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SectionLayout } from '../components/SectionLayout';
import i18n from '../i18n';
import { filterSelect } from '../test/dataTable';
import { me, renderWithHub } from '../test/fakeApi';
import { VendorOrdersPage } from './VendorOrdersPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

const order = (number: number) => ({
  id: `o${number}`, number, vendorId: 'v1', vendorName: 'Acme', currency: 'TWD', status: 'draft', owners: [], buyers: [], externalOrderNo: '', placedAt: null, expectedDeliveryDate: '',
  lineCount: 1, teamIds: [], netBase: '10', provisional: false, incomplete: [], receivingState: null, accountingState: null, completed: null, restricted: false,
});

describe('vendor order list pages', () => {
  it('keeps the page and filters in the URL, and a filter change returns to the first page', async () => {
    const router = createMemoryRouter([{ path: '/vendor-orders', element: <VendorOrdersPage /> }], { initialEntries: ['/vendor-orders?status=draft'] });
    const { calls } = renderWithHub(<RouterProvider router={router} />, {
      'GET /meta': { baseCurrency: 'TWD', supportedCurrencies: ['TWD'] },
      'GET /me': me(),
      'GET /teams': { items: [], nextCursor: null },
      'GET /vendors': { items: [], nextCursor: null },
      'GET /vendor-orders': (_b: unknown, url: URL) => (url.searchParams.get('cursor') ? { items: [order(2)], nextCursor: null } : { items: [order(1)], nextCursor: 'c2' }),
    });
    await screen.findByRole('link', { name: 'VO-1' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next page' })); });
    await screen.findByRole('link', { name: 'VO-2' });
    expect(screen.queryByRole('link', { name: 'VO-1' })).toBeNull();
    expect(router.state.location.search).toBe('?status=draft&cursor=c2');
    fireEvent.change(screen.getByPlaceholderText(/Search by VO number/), { target: { value: 'x' } });
    await waitFor(() => expect(router.state.location.search).toBe('?status=draft&q=x'));
    await waitFor(() => expect(calls.filter((c) => c.path === '/vendor-orders').at(-1)!.query.get('cursor')).toBeNull());
  });
});

describe('the buyers of vendor orders', () => {
  it('are a column, and the URL filters by buyer', async () => {
    const router = createMemoryRouter([{ path: '/vendor-orders', element: <VendorOrdersPage /> }], { initialEntries: ['/vendor-orders?buyerId=me&status=draft'] });
    const { calls } = renderWithHub(<RouterProvider router={router} />, {
      'GET /meta': { baseCurrency: 'TWD', supportedCurrencies: ['TWD'] },
      'GET /me': me(),
      'GET /teams': { items: [], nextCursor: null },
      'GET /vendors': { items: [], nextCursor: null },
      'GET /vendor-orders': { items: [{ ...order(1), buyers: [{ id: 'u1', displayName: 'Alice' }] }], nextCursor: null },
    });
    await screen.findByRole('link', { name: 'VO-1' });
    expect(screen.getByRole('columnheader', { name: 'Buyers' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Alice' })).toBeTruthy();
    const query = calls.find((c) => c.path === '/vendor-orders')!.query;
    expect([query.get('buyerId'), query.get('status')]).toEqual(['me', 'draft']);
    expect((await filterSelect('Buyer')).textContent).toContain('Mine');
  });
});

const vendor = (id: string, name: string, defaultCurrency: string) => ({ id, name, defaultCurrency, active: true, version: 1 });

function open(isPurchaser: boolean) {
  const router = createMemoryRouter(
    [{ path: '/vendor-orders', element: <SectionLayout title="Purchasing" tabs={[]}><VendorOrdersPage /></SectionLayout> }, { path: '/vendor-orders/:id', element: <p>opened order</p> }],
    { initialEntries: ['/vendor-orders'] },
  );
  const r = renderWithHub(<RouterProvider router={router} />, {
    'GET /meta': { baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'] },
    'GET /me': me({ isPurchaser }),
    'GET /teams': { items: [], nextCursor: null },
    'GET /vendors': { items: [vendor('v1', 'Acme', 'TWD'), vendor('v2', 'Beta', 'USD')], nextCursor: null },
    'GET /vendor-orders': { items: [order(1)], nextCursor: null },
    'POST /vendor-orders': order(9),
  });
  return { router, ...r };
}

describe('creating a vendor order', () => {
  it('is not offered to those who are not purchasers', async () => {
    open(false);
    await screen.findByRole('link', { name: 'VO-1' });
    expect(screen.queryByRole('button', { name: 'New order' })).toBeNull();
  });

  it.each([
    ['', { vendorId: 'v1' }],
    ['USD', { vendorId: 'v1', currency: 'USD' }],
  ])('sends the vendor and the currency "%s", then opens the order', async (currency, body) => {
    const { router, calls } = open(true);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'New order' })); });
    const dialog = await screen.findByRole('dialog');
    const create = within(dialog).getByRole('button', { name: 'Create order' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    await within(dialog).findByRole('option', { name: 'Acme' });
    await within(dialog).findByRole('option', { name: 'USD' });
    fireEvent.change(within(dialog).getByLabelText(/^Vendor/), { target: { value: 'v1' } });
    if (currency) fireEvent.change(within(dialog).getByLabelText('Currency'), { target: { value: currency } });
    await act(async () => { fireEvent.click(create); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/vendor-orders/o9'));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.body).toEqual(body);
    expect(post.headers['if-match']).toBeUndefined();
  });
});
