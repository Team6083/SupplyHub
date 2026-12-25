import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { me, renderWithHub } from '../test/fakeApi';
import { VendorOrdersPage } from './VendorOrdersPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

const order = (number: number) => ({
  id: `o${number}`, number, vendorId: 'v1', vendorName: 'Acme', currency: 'TWD', status: 'draft', owners: [], externalOrderNo: '', placedAt: null, expectedDeliveryDate: '',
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
