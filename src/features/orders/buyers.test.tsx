import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { resetWrittenVersions } from '../../api/versioned';
import type { CostEntry, Me, VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { openRowMenu, rowWith } from '../../test/dataTable';
import { apiError, me, renderWithHub, type Routes } from '../../test/fakeApi';
import { VendorOrderView } from './VendorOrderView';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

const at = '2026-01-01T00:00:00Z';
const line = (n: number, over: Partial<VendorOrderLine> = {}): VendorOrderLine => ({
  id: `l${n}`, vendorOrderId: 'vo1', lineNo: n, teamId: 't1', itemId: null, requester: null, batchId: null, name: `Part ${n}`, sku: 'S-1', productUrl: '', neededBy: null,
  quantity: 2, unitsPerPack: 1, unitPrice: '10', returnedQuantity: 0, expectedQuantity: 2, receivedQuantity: 0, openProblemQuantity: 0, closure: null, status: 'draft', lineC: '20',
  costProvisional: false, separateProvisional: false, costBase: '20', sharedBase: '20', separateBase: '0', totalBase: '20', createdAt: at, updatedAt: at,
  vendorOrderVersion: 1, vendorOrderNumber: 1, problems: [], ...over,
});
const entry = (over: Partial<CostEntry> = {}): CostEntry => ({
  id: 'c1', vendorOrderId: 'vo1', type: 'shipping', settlement: 'with_checkout', currency: 'TWD', amount: '50', actualAmountBase: null, amountBase: null, provisional: false,
  refundMethod: null, allocation: { mode: 'all' }, note: 'freight', source: 'manual', sourceId: null, voided: null, createdBy: 'u9', createdAt: at, updatedAt: at, version: 1, ...over,
});
const alice = { id: 'u1', displayName: 'Alice' };
const bob = { id: 'u2', displayName: 'Bob' };
const order = (over: Partial<VendorOrder> = {}): VendorOrder => ({
  id: 'vo1', number: 1, vendorId: 'v1', vendorName: 'Acme', currency: 'TWD', status: 'draft', owners: [{ ...bob, isPurchaser: true }], buyers: [alice], externalOrderNo: '',
  placedAt: null, placedBy: null, chargedAmountBase: '55', expectedDeliveryDate: '', paymentNote: '', teamIds: ['t1'], batchIds: [],
  totals: { linesC: '20', checkoutC: '0', originalC: '20', factor: '1', factorProvisional: false, targetBase: '20', sharedBase: '20', separateBase: '0', netBase: '20', provisional: false, incomplete: [] },
  receivingState: null, accountingState: null, completed: null, cancellation: null, createdBy: 'u9', createdAt: at, updatedAt: at, version: 3,
  lines: [line(1)], costEntries: [entry()], restricted: false, otherTeams: null, visibleTotalBase: null, invariantOk: true, ...over,
});

const carol = { id: 'u3', username: 'carol', email: 'carol@example.org', displayName: 'Carol' };

async function mount(over: Partial<VendorOrder> = {}, caller: Me = me(), extra: Routes = {}) {
  const current = order(over);
  const r = renderWithHub(<MemoryRouter><VendorOrderView id="vo1" /></MemoryRouter>, {
    'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], lookupEnabled: false, emailEnabled: false },
    'GET /me': caller,
    'GET /teams': { items: [], nextCursor: null },
    'GET /vendors': { items: [{ id: 'v1', name: 'Acme', active: true, defaultCurrency: 'TWD', notes: '', partbookCompanyId: null, version: 1 }], nextCursor: null },
    'GET /users': (_b: unknown, url: URL) => ({ items: url.searchParams.get('q') ? [carol] : [], nextCursor: null }),
    'GET /audit': { items: [], nextCursor: null },
    'GET /vendor-orders/vo1': current,
    'PUT /vendor-orders/vo1': current,
    'PUT /vendor-order-lines/l1': current,
    'POST /vendor-orders/vo1/cost-entries': current,
    ...extra,
  });
  await screen.findByRole('heading', { name: 'VO-1 · Acme' });
  return { ...r, writes: () => r.calls.filter((c) => c.method !== 'GET') };
}

const click = async (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole('button', { name }) as HTMLButtonElement;
const noButton = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();
const details = () => screen.getByLabelText('Vendor order number').closest('form')!;

describe('a buyer of a draft order', () => {
  it('may price, fill in and place it, and nothing else', async () => {
    const o = await mount();
    expect(button('Mark as placed').disabled).toBe(false);
    for (const name of ['Cancel order', 'Add line', 'Add items to purchase']) noButton(name);
    // Without a batch to open, the line has no action left.
    expect(within(rowWith('Part 1')).queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.getAllByLabelText(/^Unit price of line 1/).length).toBeGreaterThan(0);
    for (const label of [/^Vendor$/, /^Currency/, /^Amount charged/, 'Add a buyer']) expect(within(details()).queryByLabelText(label)).toBeNull();
    expect(within(details()).queryByRole('checkbox')).toBeNull();

    type(screen.getByLabelText('Vendor order number'), 'NO-1');
    await click(button('Save', details()));
    await waitFor(() => expect(o.writes()).toHaveLength(1));
    expect(o.writes()[0]!.body).toEqual({
      vendorId: 'v1', currency: 'TWD', ownerIds: ['u2'], externalOrderNo: 'NO-1', chargedAmountBase: '55', expectedDeliveryDate: '', paymentNote: '',
    });
    expect(o.calls.some((c) => c.path === '/users')).toBe(false);
  });

  it('adds a cost paid with the goods, with no settlement to choose', async () => {
    const o = await mount();
    await click(button('Add cost or adjustment'));
    const d = await screen.findByRole('dialog');
    expect(within(d).queryByLabelText(/^Paid/)).toBeNull();
    expect(within(d).queryByText(i18n.t('purchasing:costs.placedOnlyHint'))).toBeNull();
    type(within(d).getByLabelText(/^Amount/), '10');
    await click(button('Save', d));
    await waitFor(() => expect(o.writes()[0]?.body).toMatchObject({ type: 'shipping', settlement: 'with_checkout', currency: 'TWD' }));
  });
});

describe('a buyer of a placed order', () => {
  const placed: Partial<VendorOrder> = {
    status: 'placed', placedAt: at, lines: [line(1, { status: 'ordered' })],
    costEntries: [entry(), entry({ id: 'c2', type: 'refund', settlement: 'separate', amount: '-5', note: 'sent back' })],
  };

  it('fills in the charged amount but cannot undo placing or touch a separate entry', async () => {
    const o = await mount(placed);
    noButton('Undo placing');
    noButton('Mark as placed');
    expect(within(rowWith('sent back')).queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(await openRowMenu(rowWith('freight'))).toEqual(['Edit entry', 'Void entry']);
    type(within(details()).getByLabelText(/^Amount charged/), '60');
    await click(button('Save', details()));
    await waitFor(() => expect(o.writes()[0]?.body).toMatchObject({ chargedAmountBase: '60', ownerIds: ['u2'] }));
    expect(o.writes()[0]!.body).not.toHaveProperty('buyerIds');
  });

  it('adds with-checkout entries only, which is what a new one starts as', async () => {
    const o = await mount(placed);
    await click(button('Add cost or adjustment'));
    const d = await screen.findByRole('dialog');
    expect(within(d).queryByRole('option', { name: 'Refund' })).toBeNull();
    expect(within(d).queryByRole('option', { name: 'Extra charge' })).toBeNull();
    type(within(d).getByLabelText(/^Amount/), '10');
    await click(button('Save', d));
    await waitFor(() => expect(o.writes()[0]?.body).toMatchObject({ type: 'shipping', settlement: 'with_checkout' }));
  });
});

describe('purchasers and buyers', () => {
  it('leaves a purchaser who is also a buyer every purchaser right', async () => {
    await mount({}, me({ isPurchaser: true }));
    button('Cancel order');
    button('Add line');
    screen.getByRole('combobox', { name: 'Add a buyer' });
  });

  it('adds a buyer found by search and removes one', async () => {
    const o = await mount({ buyers: [bob] }, me({ isPurchaser: true }));
    const input = screen.getByRole('combobox', { name: 'Add a buyer' }) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.input(input, { target: { value: 'Ca' } });
    await waitFor(() => expect(o.calls.some((c) => c.query.get('q') === 'Ca')).toBe(true));
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await click(await screen.findByRole('option', { name: 'Carol (carol@example.org)' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Carol' })).toBeTruthy());
    expect(input.value).toBe('');
    await click(button('Remove Bob'));
    await click(button('Save', details()));
    await waitFor(() => expect(o.writes()[0]?.body).toMatchObject({ buyerIds: ['u3'] }));
  });
});

describe('a buyer removed while the page is open', () => {
  const removed = (answer: () => unknown) => {
    let gone = false;
    return mount({}, me(), {
      'GET /vendor-orders/vo1': () => (gone ? answer() : order()),
      'PUT /vendor-orders/vo1': () => {
        gone = true;
        return apiError(403, 'forbidden');
      },
    });
  };

  it('is told so when the order is not found any more', async () => {
    await removed(() => apiError(404, 'not_found'));
    await click(button('Save', details()));
    expect(await screen.findByText(i18n.t('purchasing:access.goneBody'))).toBeTruthy();
    noButton('Mark as placed');
    noButton('Save');
  });

  it('is told so, and left a read-only view, when their team still has lines on it', async () => {
    await removed(() => order({ buyers: [], restricted: true, costEntries: [] }));
    await click(button('Save', details()));
    expect(await screen.findByText(i18n.t('purchasing:access.buyerLost'))).toBeTruthy();
    noButton('Mark as placed');
    noButton('Save');
    noButton('Add cost or adjustment');
  });
});
