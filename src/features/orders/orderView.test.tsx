import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { resetWrittenVersions } from '../../api/versioned';
import type { CostEntry, VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { PurchasingPage } from '../../pages/PurchasingPage';
import { VendorOrderPage } from '../../pages/VendorOrderPage';
import { VendorOrdersPage } from '../../pages/VendorOrdersPage';
import { chooseMenuItem, openRowMenu, rowWith } from '../../test/dataTable';
import { apiError, item, me, renderWithHub, type Routes } from '../../test/fakeApi';
import { VendorOrderView } from './VendorOrderView';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

const at = '2026-01-01T00:00:00Z';
const line = (n: number, over: Partial<VendorOrderLine> = {}): VendorOrderLine => ({
  id: `l${n}`, vendorOrderId: 'vo1', lineNo: n, teamId: 't1', itemId: null, requester: null, batchId: null, name: `Part ${n}`, sku: '', productUrl: '', neededBy: null,
  quantity: 2, unitsPerPack: 1, unitPrice: '10', returnedQuantity: 0, expectedQuantity: 2, receivedQuantity: 0, openProblemQuantity: 0, closure: null, status: 'draft', lineC: '20',
  costProvisional: false, separateProvisional: false, costBase: '20', sharedBase: '20', separateBase: '0', totalBase: '20', createdAt: at, updatedAt: at,
  vendorOrderVersion: 1, vendorOrderNumber: 1, problems: [], ...over,
});
const order = (over: Partial<VendorOrder> = {}): VendorOrder => ({
  id: 'vo1', number: 1, vendorId: 'v1', vendorName: 'Acme', currency: 'TWD', status: 'draft', owners: [], buyers: [], externalOrderNo: '', placedAt: null, placedBy: null,
  chargedAmountBase: null, expectedDeliveryDate: '', paymentNote: '', teamIds: ['t1'], batchIds: [],
  totals: { linesC: '40', checkoutC: '0', originalC: '40', factor: '1', factorProvisional: false, targetBase: '40', sharedBase: '40', separateBase: '0', netBase: '40', provisional: false, incomplete: [] },
  receivingState: null, accountingState: null, completed: null, cancellation: null, createdBy: 'u1', createdAt: at, updatedAt: at, version: 3,
  lines: [line(1), line(2)], costEntries: [] as CostEntry[], restricted: false, otherTeams: null, visibleTotalBase: null, invariantOk: true, ...over,
});
const vendor = (id: string, name: string) => ({ id, name, active: true, defaultCurrency: 'TWD', notes: '', partbookCompanyId: null, version: 1 });

/** A backend holding one order: a write with a stale If-Match is refused; `change` is another person's write. */
function server(initial: Partial<VendorOrder> = {}) {
  let current = order(initial);
  const change = (over: Partial<VendorOrder>) => {
    current = { ...current, ...over, version: current.version + 1 };
  };
  const write = (apply: (body: Record<string, unknown>) => Partial<VendorOrder> = () => ({})) => (body: unknown, _url: URL, headers: Record<string, string>) => {
    if (headers['if-match'] !== `"${current.version}"`) return apiError(412, 'version_conflict');
    change(apply((body ?? {}) as Record<string, unknown>));
    return current;
  };
  const price = (id: string) => write((body) => ({ lines: current.lines.map((l) => (l.id === id ? { ...l, unitPrice: body.unitPrice as string } : l)) }));
  const routes: Routes = {
    'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], lookupEnabled: false, emailEnabled: false },
    'GET /me': me({ isPurchaser: true }),
    'GET /teams': { items: [{ id: 't1', slug: 'robotics', name: 'Robotics', description: '', archived: false }], nextCursor: null },
    'GET /vendors': { items: [vendor('v1', 'Acme'), vendor('v2', 'Beta')], nextCursor: null },
    'GET /users': { items: [], nextCursor: null },
    'GET /audit': { items: [], nextCursor: null },
    'GET /vendor-orders/vo1': () => current,
    'PUT /vendor-orders/vo1': write((body) => ({ externalOrderNo: body.externalOrderNo as string, paymentNote: body.paymentNote as string, currency: body.currency as string })),
    'PUT /vendor-order-lines/l1': price('l1'),
    'PUT /vendor-order-lines/l2': price('l2'),
    'DELETE /vendor-order-lines/l1': write(),
    'POST /vendor-order-lines/l1/close': write(),
    'POST /vendor-orders/vo1/place': write(),
    'POST /vendor-orders/vo1/cost-entries': write(),
  };
  const get = () => current;
  return { routes, change, write, get };
}

const sleep = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
/** The route, answering only after `ms`. */
const slow = (route: unknown, ms = 80) => async (...a: unknown[]) => {
  await new Promise((r) => setTimeout(r, ms));
  return typeof route === 'function' ? (route as (...x: unknown[]) => unknown)(...a) : route;
};
const click = async (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole('button', { name }) as HTMLButtonElement;
const field = (label: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByLabelText(label) as HTMLInputElement;
const details = () => field('Vendor order number').closest('form')!;
const conflictText = 'This was changed by someone else.';

async function mount(s: ReturnType<typeof server>, extra: Routes = {}) {
  const r = renderWithHub(<MemoryRouter><VendorOrderView id="vo1" /></MemoryRouter>, { ...s.routes, ...extra });
  await screen.findByRole('heading', { name: 'VO-1 · Acme' });
  return { ...r, writes: () => r.calls.filter((c) => c.method !== 'GET') };
}

const priceInput = (n: number) => screen.getAllByLabelText(new RegExp(`^Unit price of line ${n}`)).find((e) => e.tagName === 'INPUT') as HTMLInputElement;
const typePrice = async (n: number, value: string) => {
  await act(async () => { fireEvent.focus(screen.getAllByLabelText(new RegExp(`^Unit price of line ${n}`))[0]!); });
  await act(async () => { fireEvent.change(priceInput(n), { target: { value } }); });
};
const setPrice = async (n: number, value: string) => {
  await typePrice(n, value);
  await act(async () => { fireEvent.blur(priceInput(n)); });
};

describe('line prices', () => {
  it('keeps a failed save after another price is saved, and blocks placing', async () => {
    const s = server();
    const o = await mount(s, { 'PUT /vendor-order-lines/l1': slow(apiError(500, 'internal')) });
    await setPrice(1, '12');
    await setPrice(2, '13');
    await sleep(300);
    expect(priceInput(1).value).toBe('12');
    expect(screen.getByText('Not saved')).toBeTruthy();
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    expect(button('Mark as placed').disabled).toBe(true);
    expect(screen.getByText(i18n.t('purchasing:actions.placeBlockedPrice'))).toBeTruthy();
    await click(button('Mark as placed'));
    expect(o.writes().filter((c) => c.method === 'POST')).toEqual([]);
    // Reverting the price unblocks it.
    await setPrice(1, '10');
    expect(screen.queryByText('Not saved')).toBeNull();
    expect(button('Mark as placed').disabled).toBe(false);
  });

  it('does not place when Place is clicked straight from a focused price field', async () => {
    const s = server();
    const o = await mount(s, { 'PUT /vendor-order-lines/l1': slow(s.routes['PUT /vendor-order-lines/l1']) });
    await typePrice(1, '12');
    await act(async () => {
      fireEvent.blur(priceInput(1));
      fireEvent.click(button('Mark as placed'));
    });
    await sleep(300);
    expect(o.writes().map((c) => c.method)).toEqual(['PUT']);
  });

  it('sends the last typed price when it goes back before the first save returns', async () => {
    const s = server();
    const o = await mount(s, { 'PUT /vendor-order-lines/l1': slow(s.routes['PUT /vendor-order-lines/l1']) });
    await setPrice(1, '12');
    await setPrice(1, '10');
    await sleep(400);
    expect(o.writes().map((c) => (c.body as { unitPrice: string }).unitPrice)).toEqual(['12', '10']);
    expect(s.get().lines[0]!.unitPrice).toBe('10');
    expect(priceInput(1).value).toBe('10');
  });

  it('cannot open Edit line while the price of the line is being saved or has failed', async () => {
    const s = server();
    const o = await mount(s, { 'PUT /vendor-order-lines/l1': slow(s.routes['PUT /vendor-order-lines/l1'], 400) });
    await setPrice(1, '12');
    await openRowMenu(rowWith('Part 1'));
    expect((await screen.findByRole('menuitem', { name: 'Edit line' })).getAttribute('aria-disabled')).toBe('true');
    // A save that ends after the test would record its version of the order during the next ones.
    await waitFor(() => expect(o.qc.isMutating()).toBe(0));
  });

  it('reports a conflict for a first price typed before the order changed currency', async () => {
    const s = server({ currency: 'USD', lines: [line(1, { unitPrice: null }), line(2, { unitPrice: '5' })] });
    const o = await mount(s);
    await typePrice(1, '12.50');
    s.change({ currency: 'TWD', lines: [line(1, { unitPrice: null }), line(2, { unitPrice: null })] });
    await act(async () => { await o.qc.invalidateQueries(); });
    await sleep(50);
    await act(async () => { fireEvent.blur(priceInput(1)); });
    await sleep(100);
    expect(o.writes().map((c) => c.headers['if-match'])).toEqual(['"3"']);
    expect(screen.getAllByText(conflictText).length).toBeGreaterThan(0);
    expect(s.get().lines[0]!.unitPrice).toBeNull();
  });
});

describe('order view', () => {
  it('links the deliveries the order was chosen for, asking only for a user who may read them', async () => {
    const s = server();
    const deliveries: Routes = { 'GET /deliveries': { items: [{ id: 'd4', number: 4 }], nextCursor: null } };
    const first = await mount(s, deliveries);
    expect((await screen.findByRole('link', { name: 'DL-4' })).getAttribute('href')).toBe('/deliveries/d4');
    expect(first.calls.find((c) => c.path === '/deliveries')?.query.get('vendorOrderId')).toBe('vo1');
    first.unmount();

    const other = await mount(s, { ...deliveries, 'GET /me': me() });
    await waitFor(() => expect(other.qc.isFetching()).toBe(0));
    expect(other.calls.some((c) => c.path === '/deliveries')).toBe(false);
    expect(screen.queryByRole('link', { name: 'DL-4' })).toBeNull();
  });

  it('keeps the allocations reset warning after the refetch until it is closed', async () => {
    const s = server();
    const del = s.routes['DELETE /vendor-order-lines/l1'] as (...a: unknown[]) => object;
    const get = s.routes['GET /vendor-orders/vo1'];
    await mount(s, {
      'DELETE /vendor-order-lines/l1': (...a: unknown[]) => ({ ...del(...a), allocationsReset: true }),
      'GET /vendor-orders/vo1': slow(get, 50),
    });
    await openRowMenu(rowWith('Part 1'));
    await chooseMenuItem('Remove line');
    await click(button('Remove line', await screen.findByRole('dialog')));
    await sleep(300);
    const warning = i18n.t('purchasing:costs.allocationsReset');
    await click(button('Close', screen.getByText(warning).parentElement!));
    await waitFor(() => expect(screen.queryByText(warning)).toBeNull());
  });

  it('starts the details form afresh for another order', async () => {
    const s = server();
    const a = order({ externalOrderNo: 'A-NO' });
    const b = order({ id: 'vo2', number: 2, vendorName: 'Beta', vendorId: 'v2', externalOrderNo: 'B-NO', version: 2 });
    const router = createMemoryRouter([{ path: '/vendor-orders/:id', element: <VendorOrderPage /> }], { initialEntries: ['/vendor-orders/vo2'] });
    renderWithHub(<RouterProvider router={router} />, { ...s.routes, 'GET /vendor-orders/vo1': a, 'GET /vendor-orders/vo2': b });
    await screen.findByRole('heading', { name: 'VO-2 · Beta' });
    await act(async () => { await router.navigate('/vendor-orders/vo1'); });
    await screen.findByRole('heading', { name: 'VO-1 · Acme' });
    await act(async () => { await router.navigate('/vendor-orders/vo2'); });
    await screen.findByRole('heading', { name: 'VO-2 · Beta' });
    await sleep(50);
    expect(field('Vendor order number').value).toBe('B-NO');
  });

  it('does not place while the details form has unsaved edits', async () => {
    const s = server();
    await mount(s);
    type(field('Payment note'), 'x');
    await sleep(20);
    expect(button('Mark as placed').disabled).toBe(true);
    expect(screen.getByText(i18n.t('purchasing:actions.placeBlockedDetails'))).toBeTruthy();
  });

  it('sends the order\'s own vendor and currency once the order is no longer a draft', async () => {
    const s = server();
    const o = await mount(s);
    type(field('Currency'), 'USD');
    s.change({ status: 'placed' });
    await act(async () => { await o.qc.invalidateQueries(); });
    await sleep(50);
    await click(button('Save', details()));
    await sleep(50);
    expect(o.writes().map((c) => (c.body as { currency: string; vendorId: string }))).toMatchObject([{ currency: 'TWD', vendorId: 'v1' }]);
  });

  it('keeps what is typed in the details form while it is being saved', async () => {
    const s = server();
    await mount(s, { 'PUT /vendor-orders/vo1': slow(s.routes['PUT /vendor-orders/vo1']) });
    type(field('Vendor order number'), 'NO');
    await click(button('Save', details()));
    type(field('Payment note'), 'typed later');
    await sleep(300);
    expect(field('Vendor order number').value).toBe('NO');
    expect(field('Payment note').value).toBe('typed later');
  });
});

describe('cost entries and refunds', () => {
  it('ignores an actual amount that is no longer shown', async () => {
    const s = server({ status: 'placed', currency: 'USD' });
    const o = await mount(s);
    await click(button('Add cost or adjustment'));
    const d = await screen.findByRole('dialog');
    type(field(/^Amount/, d), '-10');
    type(field(/^Actual/, d), '300'); // positive: wrong for a refund
    type(field(/^Note/, d), 'n');
    type(field(/^Currency/, d), 'TWD');
    await click(button('Save', d));
    await sleep(50);
    expect(o.writes().map((c) => c.path)).toEqual(['/vendor-orders/vo1/cost-entries']);
  });

  it('ignores a refund actual amount that is no longer shown', async () => {
    const s = server({ status: 'placed', lines: [line(1, { status: 'ordered' })] });
    const o = await mount(s);
    await openRowMenu(rowWith('Part 1'));
    await chooseMenuItem('Close the missing quantity');
    const d = await screen.findByRole('dialog');
    type(field(/^Reason/, d), 'r');
    type(field(/^Refund currency/, d), 'USD');
    type(field(/^Actual amount/, d), 'abc');
    type(field(/^Refund currency/, d), 'TWD');
    await click(button('Close line', d));
    await sleep(50);
    expect(o.writes().map((c) => c.path)).toEqual(['/vendor-order-lines/l1/close']);
  });

  it('splits only over the lines the order still has', async () => {
    const s = server();
    const o = await mount(s);
    await click(button('Add cost or adjustment'));
    const d = await screen.findByRole('dialog');
    type(field(/^Amount/, d), '10');
    type(field(/^Note/, d), 'n');
    type(field(/^Split to/, d), 'manual');
    type(field(/#1 Part 1/, d), '4');
    type(field(/#2 Part 2/, d), '6');
    s.change({ lines: [line(2)] });
    await click(button('Save', d));
    await sleep(50);
    await click(button('Load latest', d));
    await sleep(50);
    type(field(/#2 Part 2/, d), '10');
    await click(button('Save', d));
    await sleep(50);
    expect((o.writes().at(-1)!.body as { allocation: unknown }).allocation).toEqual({ mode: 'manual', amounts: [{ lineId: 'l2', amount: '10' }] });
  });
});

describe('vendor order list', () => {
  it('keeps a trailing space while the search is typed', async () => {
    const router = createMemoryRouter([{ path: '/vendor-orders', element: <VendorOrdersPage /> }], { initialEntries: ['/vendor-orders'] });
    renderWithHub(<RouterProvider router={router} />, { ...server().routes, 'GET /vendor-orders': { items: [], nextCursor: null } });
    const box = await screen.findByPlaceholderText(/Search by VO number/) as HTMLInputElement;
    type(box, 'foo ');
    await sleep(500);
    expect(box.value).toBe('foo ');
  });
});

describe('adding items to a draft order', () => {
  it('does not send an added item again, and names the ones not added', async () => {
    const s = server({ lines: [] });
    let refuse = true;
    const add = s.write();
    const items = [item(1, { toPurchaseQuantity: 1, vendorId: 'v1' }), item(2, { toPurchaseQuantity: 1, vendorId: 'v1' })]
      .map((i) => ({ ...i, teamName: 'Robotics', batchNumber: 7, batchTitle: 'Spring', draftQuantity: 0 }));
    const r = renderWithHub(<MemoryRouter><PurchasingPage /></MemoryRouter>, {
      ...s.routes,
      'GET /purchasing/queue': { items: [{ vendorId: 'v1', vendorName: 'Acme', teamIds: ['t1'], inactive: false, items }] },
      'GET /vendor-orders': { items: [{ ...order(), lineCount: 0 }], nextCursor: null },
      'POST /vendor-orders/vo1/lines': (body: unknown, url: URL, headers: Record<string, string>) =>
        (refuse && (body as { itemId: string }).itemId === 'i2' ? apiError(500, 'internal') : add(body, url, headers)),
    });
    await screen.findByText('#1 Item 1');
    for (const name of ['Item 1', 'Item 2']) await click(within(rowWith(name)).getByRole('checkbox'));
    await click(button('Add to order'));
    const d = await screen.findByRole('dialog');
    await within(d).findByRole('option', { name: /Add to VO-1/ });
    type(field(/^Order/, d), 'vo1');
    await click(button('Add to order', d));
    await within(d).findByText(i18n.t('purchasing:send.notAdded', { names: 'Item 2' }));
    refuse = false;
    await click(button('Add to order', d));
    await waitFor(() => expect(r.calls.filter((c) => c.method === 'POST').map((c) => [(c.body as { itemId: string }).itemId, c.headers['if-match']]))
      .toEqual([['i1', '"3"'], ['i2', '"4"'], ['i2', '"4"']]));
  });
});

describe('the to-purchase page', () => {
  it('names the approver and the needed-by date of an item', async () => {
    const queued = { ...item(1, { status: 'approved', toPurchaseQuantity: 1, vendorId: 'v1', neededBy: '2000-01-15' }), approver: { id: 'u3', displayName: 'Carol', profile: { given_name: 'Carol', family_name: 'Reed' } }, teamName: 'Robotics', batchNumber: 7, batchTitle: 'Spring', draftQuantity: 0 };
    renderWithHub(<MemoryRouter><PurchasingPage /></MemoryRouter>, {
      'GET /purchasing/queue': { items: [{ vendorId: 'v1', vendorName: 'Acme', teamIds: ['t1'], inactive: false, items: [queued] }] },
    });
    await screen.findByText('#1 Item 1');
    expect(screen.getByText('Carol Reed')).toBeTruthy();
    expect(screen.getByText('Overdue')).toBeTruthy();
  });
});

describe('timeline', () => {
  it('names the fields and ids of an event', async () => {
    const s = server();
    const ev = {
      id: 'e1', at, actor: 'u1', objectType: 'vendor_order', objectId: 'vo1', action: 'vendor_order.updated', comment: '', operationId: '',
      changes: [
        { field: 'vendorId', from: 'v1', to: 'v2' },
        { field: 'teamId', from: 't1', to: 'gone' },
        { field: 'unitPrices', from: { '#1': '10', '#2': '5' }, to: null },
        { field: 'type', from: 'fee', to: 'tax' },
        { field: 'settlement', from: 'with_checkout', to: 'separate' },
        { field: 'amount', from: '1', to: '2' },
        { field: 'actualAmountBase', from: null, to: '30' },
        { field: 'refundMethod', from: 'cash', to: 'coupon' },
        { field: 'allocation', from: 'all', to: 'lines l1,l2' },
        { field: 'allocation', from: 'all', to: 'teams gone' },
        { field: 'costEntries.allocation', from: ['c1'], to: 'all (teams or lines changed)' },
        { field: 'note', from: 'a', to: 'b' },
      ],
    };
    await mount(s, { 'GET /audit': { items: [ev], nextCursor: null } });
    const text = (await screen.findByText(/Vendor: Acme → Beta/)).textContent!;
    for (const part of [
      'Team changed', 'Unit prices cleared: #1: 10, #2: 5', 'Type: Fee → Tax', 'Paid: With the goods → Separately', 'Amount: 1 → 2',
      'Actual amount: — → ', 'Refund method: Cash or card → Coupon (face value)', 'Split to: All lines → Lines: #1, #2', 'Split to changed',
      'Cost splits reset to all lines', 'Note: a → b',
    ]) expect(text).toContain(part);
    expect(text).not.toMatch(/gone|c1\b|costEntries|unitPrices|refundMethod|actualAmountBase/);
  });
});
