import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { resetWrittenVersions } from '../../api/versioned';
import type { CostEntry, VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { PurchasingPage } from '../../pages/PurchasingPage';
import { chooseMenuItem, openRowMenu, rowWith } from '../../test/dataTable';
import { apiError, item, me, renderWithHub, type Routes } from '../../test/fakeApi';
import { VendorOrderView } from './VendorOrderView';

vi.mock('../../config', () => ({ useRuntimeConfig: () => ({}), withBase: (p: string) => p }));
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
const entry = (over: Partial<CostEntry> = {}): CostEntry => ({
  id: 'c1', vendorOrderId: 'vo1', type: 'shipping', settlement: 'with_checkout', currency: 'TWD', amount: '50', actualAmountBase: null, amountBase: null, provisional: false,
  refundMethod: null, allocation: { mode: 'all' }, note: 'freight', source: 'manual', sourceId: null, voided: null, createdBy: 'u1', createdAt: at, updatedAt: at, version: 1, ...over,
});
const order = (over: Partial<VendorOrder> = {}): VendorOrder => ({
  id: 'vo1', number: 1, vendorId: 'v1', vendorName: 'Acme', currency: 'TWD', status: 'draft', owners: [], buyers: [], externalOrderNo: '', placedAt: null, placedBy: null,
  chargedAmountBase: null, expectedDeliveryDate: '', paymentNote: '', teamIds: ['t1'], batchIds: [],
  totals: { linesC: '40', checkoutC: '0', originalC: '40', factor: '1', factorProvisional: false, targetBase: '40', sharedBase: '40', separateBase: '0', netBase: '40', provisional: false, incomplete: [] },
  receivingState: null, accountingState: null, completed: null, cancellation: null, createdBy: 'u1', createdAt: at, updatedAt: at, version: 3,
  lines: [line(1), line(2)], costEntries: [entry()], restricted: false, otherTeams: null, visibleTotalBase: null, invariantOk: true, ...over,
});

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
    'GET /vendors': { items: [], nextCursor: null },
    'GET /users': { items: [], nextCursor: null },
    'GET /audit': { items: [], nextCursor: null },
    'GET /vendor-orders/vo1': () => current,
    'PUT /vendor-orders/vo1': write((body) => ({ externalOrderNo: body.externalOrderNo as string, paymentNote: body.paymentNote as string })),
    'PUT /vendor-order-lines/l1': price('l1'),
    'PUT /vendor-order-lines/l2': price('l2'),
    'DELETE /vendor-order-lines/l1': write(),
    'POST /vendor-order-lines/l1/close': write(),
    'POST /vendor-order-lines/l1/reopen': write(),
    'POST /vendor-order-lines': write(),
    'PUT /cost-entries/c1': write(),
    'DELETE /cost-entries/c1': write(),
    'POST /cost-entries/c1/void': write(),
    'POST /vendor-orders/vo1/place': write(),
    'POST /vendor-orders/vo1/cancel': write(),
    'POST /vendor-orders/vo1/unplace': write(),
    'POST /vendor-orders/vo1/uncancel': write(),
    'POST /vendor-orders/vo1/lines': write(),
  };
  return { routes, change };
}

const open = async (initial?: Partial<VendorOrder>) => {
  const s = server(initial);
  const r = renderWithHub(<MemoryRouter><VendorOrderView id="vo1" /></MemoryRouter>, s.routes);
  await screen.findByRole('heading', { name: 'VO-1 · Acme' });
  return { ...s, ...r, writes: () => r.calls.filter((c) => c.method !== 'GET') };
};
type Opened = Awaited<ReturnType<typeof open>>;
const versions = (o: Opened) => o.writes().map((c) => c.headers['if-match']);

const click = async (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole('button', { name }) as HTMLButtonElement;
const field = (label: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByLabelText(label) as HTMLInputElement;
/** The details form: the only form outside a dialog. */
const details = () => field('Vendor order number').closest('form')!;
const dialogGone = () => waitFor(() => expect(screen.queryByRole('dialog')?.getAttribute('data-state') ?? 'closed').toBe('closed'));
const conflictText = 'This was changed by someone else.';

/** In a dialog: the write is refused, saving is off, Load latest brings the newest version, which the retry sends. */
async function refusedThenLoaded(o: Opened, confirm: string | RegExp, whileLocked: () => void = () => {}, reload = true) {
  const dialog = screen.getByRole('dialog');
  await click(button(confirm, dialog));
  await within(dialog).findByText(conflictText);
  expect(button(confirm, dialog).disabled).toBe(true);
  whileLocked();
  if (!reload) return;
  await click(button('Load latest', dialog));
  await waitFor(() => expect(button(confirm, dialog).disabled).toBe(false));
  await click(button(confirm, dialog));
  await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
  await dialogGone();
}

describe('order writes after someone else changed the order', () => {
  it('details form: keeps the input until Load latest replaces it; the page is locked meanwhile', async () => {
    const o = await open();
    type(field('Vendor order number'), 'MINE');
    o.change({ externalOrderNo: 'THEIRS' });
    await click(button('Save', details()));
    await within(details()).findByText(conflictText);
    expect(button('Save', details()).disabled).toBe(true);
    expect(button('Mark as placed').disabled).toBe(true);
    expect(field('Vendor order number').value).toBe('MINE');
    await click(button('Load latest', details()));
    await waitFor(() => expect(field('Vendor order number').value).toBe('THEIRS'));
    expect(button('Mark as placed').disabled).toBe(false);
    type(field('Vendor order number'), 'MINE');
    await click(button('Save', details()));
    await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
  });

  it('details form: Load latest used elsewhere never drops or overwrites silently', async () => {
    const o = await open();
    type(field('Vendor order number'), 'MINE');
    o.change({ paymentNote: 'their note' });
    // Another write on the page meets the conflict (placing is off while the details form has unsaved edits).
    await act(async () => { fireEvent.focus(screen.getByLabelText(/^Unit price of line 1:/)); });
    await act(async () => { fireEvent.change(screen.getByLabelText('Unit price of line 1'), { target: { value: '11' } }); });
    await act(async () => { fireEvent.blur(screen.getByLabelText('Unit price of line 1')); });
    await screen.findAllByText(conflictText);
    // The first Load latest on the page is the one above the lines.
    await click(screen.getAllByRole('button', { name: 'Load latest' })[0]!);
    // Their change is to these fields: the typed input stays, and saving waits for this form's own Load latest.
    await waitFor(() => expect((screen.getByLabelText('Unit price of line 1') as HTMLInputElement).disabled).toBe(false));
    await within(details()).findByText(conflictText);
    expect(field('Vendor order number').value).toBe('MINE');
    expect(button('Save', details()).disabled).toBe(true);
    await click(button('Load latest', details()));
    await waitFor(() => expect(field('Payment note').value).toBe('their note'));
    expect(field('Vendor order number').value).toBe('');
    expect(button('Save', details()).disabled).toBe(false);
  });

  it('details form: input is kept and saves on the newer version when only other parts of the order changed', async () => {
    const o = await open();
    type(field('Vendor order number'), 'MINE');
    o.change({ lines: [line(1, { quantity: 5 }), line(2)] });
    // Another write on the page meets the conflict (placing is off while the details form has unsaved edits).
    await act(async () => { fireEvent.focus(screen.getByLabelText(/^Unit price of line 1:/)); });
    await act(async () => { fireEvent.change(screen.getByLabelText('Unit price of line 1'), { target: { value: '11' } }); });
    await act(async () => { fireEvent.blur(screen.getByLabelText('Unit price of line 1')); });
    await screen.findAllByText(conflictText);
    await click(screen.getAllByRole('button', { name: 'Load latest' })[0]!);
    await waitFor(() => expect(button('Save', details()).disabled).toBe(false));
    expect(within(details()).queryByText(conflictText)).toBeNull();
    expect(field('Vendor order number').value).toBe('MINE');
    await click(button('Save', details()));
    await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
    expect((o.writes().at(-1)!.body as { externalOrderNo: string }).externalOrderNo).toBe('MINE');
  });

  const priceInput = (n: number) => screen.getByLabelText(`Unit price of line ${n}`) as HTMLInputElement;
  const setPrice = async (n: number, value: string) => {
    await act(async () => { fireEvent.focus(screen.getByLabelText(new RegExp(`^Unit price of line ${n}:`))); });
    await act(async () => { fireEvent.change(priceInput(n), { target: { value } }); });
    await act(async () => { fireEvent.blur(priceInput(n)); });
  };

  it('inline price: quick successive edits follow one another without a conflict', async () => {
    const o = await open();
    await setPrice(1, '11');
    await setPrice(2, '12');
    await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
    expect(screen.queryByText(conflictText)).toBeNull();
  });

  it('inline price: a conflict keeps the price and locks the cells until Load latest replaces it', async () => {
    const o = await open();
    await act(async () => { fireEvent.focus(screen.getByLabelText(/^Unit price of line 1:/)); });
    await act(async () => { fireEvent.change(priceInput(1), { target: { value: '11' } }); });
    o.change({ lines: [line(1, { unitPrice: '99' }), line(2)] });
    await act(async () => { fireEvent.blur(priceInput(1)); });
    await screen.findAllByText(conflictText);
    expect(priceInput(1).value).toBe('11');
    expect(priceInput(2).disabled).toBe(true);
    expect(screen.getByText('Not saved')).toBeTruthy();
    // The last Load latest is the one above the table.
    await click(screen.getAllByRole('button', { name: 'Load latest' }).at(-1)!);
    await waitFor(() => expect(priceInput(1).value).toBe('99'));
    await waitFor(() => expect(screen.queryByText(conflictText)).toBeNull());
    await setPrice(1, '11');
    await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
  });

  it('line dialog: Load latest replaces the input, and closing releases the lock', async () => {
    const o = await open();
    await openRowMenu(rowWith('Part 1'));
    await chooseMenuItem('Edit line');
    let dialog = await screen.findByRole('dialog');
    type(field(/^Name/, dialog), 'Mine');
    o.change({ lines: [line(1, { name: 'Theirs' }), line(2)] });
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Save', dialog).disabled).toBe(true);
    expect(field(/^Name/, dialog).value).toBe('Mine');
    await click(button('Load latest', dialog));
    await waitFor(() => expect(field(/^Name/, dialog).value).toBe('Theirs'));
    await click(button('Save', dialog));
    await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
    await dialogGone();

    await openRowMenu(rowWith('Theirs'));
    await chooseMenuItem('Edit line');
    dialog = await screen.findByRole('dialog');
    o.change({});
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    await click(button('Cancel', dialog));
    await dialogGone();
    await waitFor(() => expect(button('Mark as placed').disabled).toBe(false));
  });

  it('cost entry dialog: Load latest replaces the input', async () => {
    const o = await open();
    await openRowMenu(rowWith('freight'));
    await chooseMenuItem('Edit entry');
    const dialog = await screen.findByRole('dialog');
    type(field(/^Amount/, dialog), '60');
    o.change({ costEntries: [entry({ amount: '70' })] });
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Save', dialog).disabled).toBe(true);
    expect(field(/^Amount/, dialog).value).toBe('60');
    await click(button('Load latest', dialog));
    await waitFor(() => expect(field(/^Amount/, dialog).value).toBe('70'));
    await click(button('Save', dialog));
    await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
  });

  const rowAction = (row: string, action: string) => async () => {
    await openRowMenu(rowWith(row));
    await chooseMenuItem(action);
  };
  const header = (name: string) => () => click(button(name));
  const closed = { type: 'short_accepted' as const, reason: 'short', by: 'u1', at };
  const placed: Partial<VendorOrder> = { status: 'placed' };

  it.each([
    ['remove line', {}, rowAction('Part 1', 'Remove line'), 'Remove line', null],
    ['delete entry', {}, rowAction('freight', 'Delete entry'), 'Delete entry', null],
    ['void entry', placed, rowAction('freight', 'Void entry'), 'Void entry', 'Reason'],
    ['close line', placed, rowAction('Part 1', 'Close the missing quantity'), 'Close line', 'Reason'],
    ['reopen line', { ...placed, lines: [line(1, { closure: closed as never })] }, rowAction('Part 1', 'Reopen line'), 'Reopen line', 'Reason'],
    ['cancel order', {}, header('Cancel order'), 'Cancel order', 'Reason'],
    ['undo placing', placed, header('Undo placing'), 'Undo placing', 'Reason'],
    ['undo cancel', { status: 'cancelled' as const }, header('Undo cancel'), 'Undo cancel', 'Reason'],
  ] as const)('%s: locked until Load latest, keeping the reason', async (_name, initial, ask, confirm, reason) => {
    const o = await open(initial as Partial<VendorOrder>);
    await ask();
    const dialog = await screen.findByRole('dialog');
    if (reason) type(field(new RegExp(`^${reason}`), dialog), 'because');
    o.change({});
    await refusedThenLoaded(o, confirm, () => {
      if (reason) expect(field(new RegExp(`^${reason}`), dialog).value).toBe('because');
    });
  });

  it('place: locked until Load latest', async () => {
    const o = await open();
    o.change({});
    await click(button('Mark as placed'));
    await screen.findAllByText(conflictText);
    expect(button('Mark as placed').disabled).toBe(true);
    await click(screen.getAllByRole('button', { name: 'Load latest' })[0]!);
    await waitFor(() => expect(button('Mark as placed').disabled).toBe(false));
    await click(button('Mark as placed'));
    await waitFor(() => expect(versions(o)).toEqual(['"3"', '"4"']));
  });
});

const queueItem = (over: Record<string, unknown> = {}) => ({
  ...item(1, { name: 'Servo', status: 'approved', vendorId: 'v1', toPurchaseQuantity: 1, ...over }), teamName: 'Robotics', batchNumber: 7, batchTitle: 'Spring order', draftQuantity: 0,
});
const queue = (items: unknown[]) => ({ items: items.length ? [{ vendorId: 'v1', vendorName: 'Acme', inactive: false, teamIds: ['t1'], items }] : [] });

describe('purchasing queue after someone else changed things', () => {
  function openQueue(extra: Routes = {}) {
    let current: ReturnType<typeof queueItem> | null = queueItem();
    let version = 1;
    const routes: Routes = {
      ...server().routes,
      'GET /purchasing/queue': () => queue(current ? [current] : []),
      ...['unpurchasable', 'external'].reduce<Routes>((all, a) => ({
        ...all,
        [`POST /items/i1/${a}`]: (_b: unknown, _u: URL, h: Record<string, string>) => (h['if-match'] === `"${version}"` ? current : apiError(412, 'version_conflict')),
      }), {}),
      ...extra,
    };
    const r = renderWithHub(<MemoryRouter><PurchasingPage /></MemoryRouter>, routes);
    return {
      ...r,
      change: (gone = false) => {
        version += 1;
        current = gone ? null : queueItem({ version });
      },
      sent: () => r.calls.filter((c) => c.method === 'POST').map((c) => c.headers['if-match']),
    };
  }

  it.each(['Mark unpurchasable', 'Mark as handled outside the system'])('%s: locked until Load latest, keeping the reason', async (action) => {
    const o = openQueue();
    await screen.findByText(/Servo/);
    await openRowMenu(rowWith('Servo'));
    await chooseMenuItem(action);
    const dialog = await screen.findByRole('dialog');
    type(field(/^Reason/, dialog), 'because');
    o.change();
    await click(button(action, dialog));
    await within(dialog).findByText(conflictText);
    expect(button(action, dialog).disabled).toBe(true);
    expect(field(/^Reason/, dialog).value).toBe('because');
    await click(button('Load latest', dialog));
    await waitFor(() => expect(button(action, dialog).disabled).toBe(false));
    await click(button(action, dialog));
    await waitFor(() => expect(o.sent()).toEqual(['"1"', '"2"']));
  });

  it('closes the dialog, saying why, when Load latest finds the item gone', async () => {
    const o = openQueue();
    await screen.findByText(/Servo/);
    await openRowMenu(rowWith('Servo'));
    await chooseMenuItem('Mark unpurchasable');
    const dialog = await screen.findByRole('dialog');
    type(field(/^Reason/, dialog), 'because');
    o.change(true);
    await click(button('Mark unpurchasable', dialog));
    await click(await within(dialog).findByRole('button', { name: 'Load latest' }));
    await dialogGone();
    expect(await screen.findByText('This item is no longer waiting to be bought.')).toBeTruthy();
  });

  it('adding to a draft order: locked until Load latest, then sends the draft\'s new version', async () => {
    let version = 3;
    const summary = () => ({ id: 'vo1', number: 1, lineCount: 2, version, status: 'draft' });
    const o = openQueue({
      'GET /vendors': { items: [{ id: 'v1', name: 'Acme', active: true, defaultCurrency: 'TWD', aliases: [] }], nextCursor: null },
      'GET /vendor-orders': () => ({ items: [summary()], nextCursor: null }),
      'GET /vendor-orders/vo1': () => order({ version }),
      'POST /vendor-orders/vo1/lines': (_b: unknown, _u: URL, h: Record<string, string>) => (h['if-match'] === `"${version}"` ? order({ version: version + 1 }) : apiError(412, 'version_conflict')),
    });
    await screen.findByText(/Servo/);
    await click(screen.getByRole('checkbox', { name: 'Select row' }));
    await click(button('Add to order'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Add to VO-1 (2 lines)' });
    type(field('Order', dialog), 'vo1');
    version = 4;
    await click(button('Add to order', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Add to order', dialog).disabled).toBe(true);
    expect(field('Order', dialog).value).toBe('vo1');
    await click(button('Load latest', dialog));
    await waitFor(() => expect(button('Add to order', dialog).disabled).toBe(false));
    await click(button('Add to order', dialog));
    await waitFor(() => expect(o.sent()).toEqual(['"3"', '"4"']));
  });
});

describe('one order page', () => {
  it('keeps the page and an open dialog when a refetch fails', async () => {
    let broken = false;
    const s = server();
    const current = s.routes['GET /vendor-orders/vo1'] as () => VendorOrder;
    const r = renderWithHub(<MemoryRouter><VendorOrderView id="vo1" /></MemoryRouter>, { ...s.routes, 'GET /vendor-orders/vo1': () => (broken ? apiError(500, 'internal') : current()) });
    await screen.findByRole('heading', { name: 'VO-1 · Acme' });
    await click(button('Add line'));
    const dialog = await screen.findByRole('dialog');
    type(field(/^Name/, dialog), 'Typed');
    broken = true;
    await act(async () => { await r.qc.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('alert', { hidden: true })).toBeTruthy());
    expect(screen.getByRole('heading', { name: 'VO-1 · Acme', hidden: true })).toBeTruthy();
    expect(field(/^Name/, dialog).value).toBe('Typed');
  });
});
