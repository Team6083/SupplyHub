import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Candidate } from '../api/procurementHub/types';
import { draftKey } from '../features/receiving/deliveryDraft';
import i18n from '../i18n';
import { apiError, me, renderWithHub, type Routes } from '../test/fakeApi';
import { DeliveryNewPage } from './DeliveryNewPage';

beforeAll(() => {
  void i18n.changeLanguage('en');
});
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const candidate = (over: Partial<Candidate> = {}): Candidate => ({
  vendorOrderLineId: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, vendorName: 'Acme', placedAt: null, lineNo: 1, name: 'Servo', sku: 'SRV-1',
  quantity: 5, unitsPerPack: 1, receivedQuantity: 2, capacity: 3, matchedBy: 'sku', score: 1, suggestedGoodQuantity: 0, suggestedProblemQuantity: 0, ...over,
});

function open(extra: Routes = {}, userId = 'u1') {
  const router = createMemoryRouter(
    [
      { path: '/deliveries/new', element: <DeliveryNewPage /> },
      { path: '/deliveries/:id', element: <p>Delivery page</p> },
    ],
    { initialEntries: ['/deliveries/new'] },
  );
  return renderWithHub(<RouterProvider router={router} />, {
    'GET /me': me({ id: userId, isReceiver: true }),
    'GET /purchasing/match-candidates': { items: [] },
    'POST /deliveries': { id: 'd1' },
    ...extra,
  });
}

const source = () => screen.findByRole('textbox', { name: 'Source' });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

const storedDraft = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 1, receivedAt: '2026-11-30', source: 'Acme', note: 'left at the door',
    lines: [{ sku: 'SRV-1', name: '', good: '2', problem: '0', problemType: '', problemNote: '', chosen: [] }],
    ...over,
  });

describe('new delivery draft', () => {
  it('is written after typing and restored after a remount, with a notice', async () => {
    const first = open();
    type(await source(), 'Acme');
    await waitFor(() => expect(localStorage.getItem(draftKey('u1'))).toContain('Acme'));
    first.unmount();

    open();
    expect(((await source()) as HTMLInputElement).value).toBe('Acme');
    expect(screen.getByText('Draft restored')).toBeTruthy();
  });

  it('writes the latest input when the page is left before the debounce fires', async () => {
    const first = open();
    type(await source(), 'Carrier');
    first.unmount();
    expect(localStorage.getItem(draftKey('u1'))).toContain('Carrier');
  });

  it('does not store an untouched form', async () => {
    const first = open();
    await source();
    await act(() => new Promise((r) => setTimeout(r, 500)));
    first.unmount();
    expect(localStorage.getItem(draftKey('u1'))).toBeNull();
  });

  it('is cleared after a successful save', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft());
    const { calls } = open();
    await screen.findByText('Draft restored');
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ receivedAt: '2026-11-30', source: 'Acme', note: 'left at the door' });
    expect(localStorage.getItem(draftKey('u1'))).toBeNull();
  });

  it('can be discarded, which clears storage and resets the form', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft());
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));
    expect(screen.queryByText('Draft restored')).toBeNull();
    expect(((await source()) as HTMLInputElement).value).toBe('');
    expect((within(screen.getByRole('region', { name: 'Line 1' })).getByRole('textbox', { name: 'SKU' }) as HTMLInputElement).value).toBe('');
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(localStorage.getItem(draftKey('u1'))).toBeNull();
  });

  it('is not shown to another user on the same browser', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft());
    open({}, 'u2');
    expect(((await source()) as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('Draft restored')).toBeNull();
    expect(localStorage.getItem(draftKey('u1'))).not.toBeNull();
  });

  it('ignores corrupt JSON and an unknown version', async () => {
    localStorage.setItem(draftKey('u1'), '{not json');
    const first = open();
    expect(((await source()) as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('Draft restored')).toBeNull();
    first.unmount();

    localStorage.setItem(draftKey('u1'), storedDraft({ v: 2 }));
    open();
    expect(((await source()) as HTMLInputElement).value).toBe('');
    expect(localStorage.getItem(draftKey('u1'))).toBeNull();
  });

  it('works when storage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const { calls, unmount } = open();
    type(await source(), 'Acme');
    type(within(screen.getByRole('region', { name: 'Line 1' })).getByRole('textbox', { name: 'SKU' }), 'X-1');
    await act(() => new Promise((r) => setTimeout(r, 500)));
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ source: 'Acme' });
    unmount();
  });

  it('drops picked order lines that are no longer open and uses current capacity', async () => {
    localStorage.setItem(
      draftKey('u1'),
      storedDraft({
        lines: [{ sku: 'SRV-1', name: '', good: '5', problem: '0', problemType: '', problemNote: '', chosen: [{ vendorOrderLineId: 'gone', capacity: 4 }, { vendorOrderLineId: 'vol1', capacity: 9 }] }],
      }),
    );
    const { calls } = open({ 'GET /purchasing/match-candidates': { items: [candidate()] } });
    await screen.findByText('Gets 3 good, 0 with a problem');
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
    const body = calls.find((c) => c.method === 'POST')?.body as { lines: { matches?: unknown[] }[] };
    expect(body.lines[0]?.matches).toEqual([{ vendorOrderLineId: 'vol1', goodQuantity: 3, problemQuantity: 0 }]);
  });

  it('is cleared when the save succeeds after the page was already left', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft());
    const { calls, unmount } = open();
    await screen.findByText('Draft restored');
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    unmount();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(localStorage.getItem(draftKey('u1'))).toBeNull();
  });

  it('prunes stale picks on several lines in the same render', async () => {
    const line = (id: string) => ({ sku: 'SRV-1', name: '', good: '5', problem: '0', problemType: '', problemNote: '', chosen: [{ vendorOrderLineId: 'gone', capacity: 4 }, { vendorOrderLineId: id, capacity: 9 }] });
    localStorage.setItem(draftKey('u1'), storedDraft({ lines: [line('vol1'), line('vol2')] }));
    const { calls } = open({ 'GET /purchasing/match-candidates': { items: [candidate(), candidate({ vendorOrderLineId: 'vol2', lineNo: 2 })] } });
    await waitFor(() => expect(screen.getAllByText('Gets 3 good, 0 with a problem')).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
    const body = calls.find((c) => c.method === 'POST')?.body as { lines: { matches?: unknown[] }[] };
    const only = (vendorOrderLineId: string) => [{ vendorOrderLineId, goodQuantity: 3, problemQuantity: 0 }];
    expect(body.lines.map((l) => l.matches)).toEqual([only('vol1'), only('vol2')]);
  });

  it('writes at once when the page is hidden or left, while still mounted', async () => {
    open();
    type(await source(), 'Hidden');
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(localStorage.getItem(draftKey('u1'))).toContain('Hidden');
    visibility.mockRestore();

    type(await source(), 'Pagehide');
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(draftKey('u1'))).toContain('Pagehide');
  });
});

describe('new delivery limits', () => {
  const draftLine = (over: Record<string, unknown>) => ({ sku: '', name: 'x', good: '1', problem: '0', problemType: '', problemNote: '', chosen: [], ...over });
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save box' }));

  it('says at the line which field is over the size the server takes, counted in bytes', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft({
      lines: [draftLine({ sku: 'S'.repeat(101) }), draftLine({ name: '馬'.repeat(101) }), draftLine({ problem: '1', problemType: 'damaged', problemNote: 'n'.repeat(1001) })],
    }));
    const { calls } = open();
    await source();
    save();
    const at = (n: number) => within(screen.getByRole('region', { name: `Line ${n}` }));
    expect(at(1).getByText(/at most 100 bytes/)).toBeTruthy();
    expect(at(2).getByText(/at most 300 bytes/)).toBeTruthy();
    expect(at(3).getByText(/at most 1000 bytes/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('refuses more than 200 lines and says how many there are', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft({ lines: Array.from({ length: 201 }, () => draftLine({})) }));
    const { calls } = open();
    await source();
    expect(screen.getByText(/201 lines/)).toBeTruthy();
    save();
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  }, 60_000);
});

describe('two box lines for one order line', () => {
  it('give the second only what the first left, on screen and in the save', async () => {
    const chosen = [{ vendorOrderLineId: 'vol1', capacity: 3 }];
    const draftLine = (sku: string) => ({ sku, name: '', good: '2', problem: '0', problemType: '', problemNote: '', chosen });
    localStorage.setItem(draftKey('u1'), storedDraft({ lines: [draftLine('SRV-1'), draftLine('srv-1')] }));
    const { calls } = open({ 'GET /purchasing/match-candidates': { items: [candidate()] } });
    await source();
    const at = (n: number) => within(screen.getByRole('region', { name: `Line ${n}` }));
    await waitFor(() => expect(at(2).getByText('Gets 1 good, 0 with a problem')).toBeTruthy());
    expect(at(1).getByText('Gets 2 good, 0 with a problem')).toBeTruthy();
    expect(at(2).getByText(/1 more than the chosen lines lack/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
    const body = calls.find((c) => c.method === 'POST')?.body as { lines: { matches: { goodQuantity: number }[] }[] };
    expect(body.lines.map((l) => l.matches.map((m) => m.goodQuantity))).toEqual([[2], [1]]);
  });
});

describe('new delivery with chosen vendor orders', () => {
  const summary = (id: string, number: number, externalOrderNo = '') => ({ id, number, vendorName: 'Acme', externalOrderNo });
  const offered = [candidate({ matchedBy: 'order' }), candidate({ vendorOrderLineId: 'vol2', lineNo: 2, name: 'Horn', sku: 'HRN-1', matchedBy: 'order' })];
  const routes: Routes = {
    'GET /vendor-orders': (_b: unknown, url: URL) => ({
      items: url.searchParams.get('receivingState') === 'none' ? [summary('vo1', 12, 'SO-998')] : [summary('vo2', 13)],
      nextCursor: null,
    }),
    'GET /purchasing/match-candidates': (_b: unknown, url: URL) => ({ items: url.searchParams.get('sku') || url.searchParams.get('name') ? [] : offered }),
  };
  const quantity = (n: number) => screen.findByRole<HTMLInputElement>('textbox', { name: `Received from VO-12 #${n}` });
  const posted = (calls: { method: string; body: unknown }[]) => calls.find((c) => c.method === 'POST')?.body;
  const sent = (over: Record<string, unknown>) => ({ problemQuantity: 0, problemType: '', problemNote: '', ...over });
  const match = (vendorOrderLineId: string, goodQuantity: number) => [{ vendorOrderLineId, goodQuantity, problemQuantity: 0 }];

  it('finds an order by the vendor number, sends only lines with a quantity, matched, and no untouched line', async () => {
    const { calls } = open(routes);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose orders' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('checkbox', { name: /VO-13/ });
    type(within(dialog).getByRole('textbox', { name: 'Search order, vendor or their order number' }), 'so-998');
    expect(within(dialog).queryByRole('checkbox', { name: /VO-13/ })).toBeNull();
    const order = within(dialog).getByRole('checkbox', { name: /VO-12/ });
    fireEvent.click(order);
    await waitFor(() => expect(order.closest('label')?.getAttribute('data-state')).toBe('checked'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use these orders' }));

    expect((await quantity(1)).value).toBe('');
    type(await quantity(2), '2');
    type(await quantity(1), '0');
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
    expect(posted(calls)).toMatchObject({ vendorOrderIds: ['vo1'] });
    expect((posted(calls) as { lines: unknown[] }).lines).toEqual([sent({ sku: 'HRN-1', name: 'Horn', goodQuantity: 2, matches: match('vol2', 2) })]);
    // Saving may refetch the list, so only what is asked for counts, not how often.
    expect(new Set(calls.filter((c) => c.path === '/vendor-orders').map((c) => `${c.query.get('status')} ${c.query.get('receivingState')}`))).toEqual(new Set(['placed none', 'placed partial']));
  });

  it('keeps the orders and quantities in the draft, and passes the orders to a typed line', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft({ orders: [{ id: 'vo1', number: 12, vendorName: 'Acme' }] }));
    const first = open(routes);
    type(await quantity(2), '1');
    first.unmount();

    const { calls } = open(routes);
    expect((await quantity(2)).value).toBe('1');
    expect(screen.getByRole('button', { name: 'Remove VO-12' })).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.query.get('sku') === 'SRV-1' && c.query.get('vendorOrderIds') === 'vo1')).toBe(true));
    // The restored typed line has the same SKU as the first order line, which is therefore not entered again.
    expect(screen.getByText('Entered in line 1 below.')).toBeTruthy();
    expect((await quantity(1)).disabled).toBe(true);
  });

  it('loads a draft stored without orders', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft());
    const { calls } = open(routes);
    expect(((await source()) as HTMLInputElement).value).toBe('Acme');
    expect(screen.queryByRole('button', { name: /^Remove VO/ })).toBeNull();
    expect(calls.some((c) => c.query.has('vendorOrderIds'))).toBe(false);
  });

  it('moves an order line to a box line for problem units', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft({ source: '', note: '', orders: [{ id: 'vo1', number: 12, vendorName: 'Acme' }], lines: [{ sku: '', name: '', good: '1', problem: '0', problemType: '', problemNote: '', chosen: [] }] }));
    open(routes);
    fireEvent.click(await screen.findByRole('button', { name: 'Damaged or wrong units of VO-12 #2' }));
    const line = within(screen.getByRole('region', { name: 'Line 1' }));
    expect((line.getByRole('textbox', { name: 'SKU' }) as HTMLInputElement).value).toBe('HRN-1');
    expect(screen.getByText('Entered in line 1 below.')).toBeTruthy();
    expect((await quantity(2)).disabled).toBe(true);
  });

  it('says that a chosen order is no longer placed', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft({ orders: [{ id: 'vo1', number: 12, vendorName: 'Acme' }] }));
    open({ ...routes, 'POST /deliveries': apiError(422, 'order_not_placed') });
    await quantity(1);
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    expect(await screen.findByText(/no longer placed/)).toBeTruthy();
  });
});

describe('new delivery pack sizes', () => {
  it('shows the pack size of an order line, restoring a draft stored without one', async () => {
    localStorage.setItem(draftKey('u1'), storedDraft({
      orders: [{ id: 'vo1', number: 12, vendorName: 'Acme' }],
      lines: [{ sku: '', name: '', good: '1', problem: '0', problemType: '', problemNote: '', chosen: [] }],
      received: [{ vendorOrderLineId: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, vendorName: 'Acme', lineNo: 1, name: 'Servo', sku: 'SRV-1', capacity: 3, good: '2', fromScan: false }],
    }));
    open({ 'GET /purchasing/match-candidates': { items: [candidate({ unitsPerPack: 30 })] } });
    expect(await screen.findByText(/· pack of 30 ·/)).toBeTruthy();
    expect((screen.getByRole('textbox', { name: 'Received from VO-12 #1' }) as HTMLInputElement).value).toBe('2');
  });
});
