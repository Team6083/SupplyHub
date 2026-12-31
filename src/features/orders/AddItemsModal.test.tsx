import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { resetWrittenVersions } from '../../api/versioned';
import type { VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { apiError, item, me, renderWithHub } from '../../test/fakeApi';
import { VendorOrderView } from './VendorOrderView';

vi.mock('../../config', () => ({ useRuntimeConfig: () => ({}), withBase: (p: string) => p }));
beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

const at = '2026-01-01T00:00:00Z';
const line = (n: number, itemId: string): VendorOrderLine => ({
  id: `l${n}`, vendorOrderId: 'vo1', lineNo: n, teamId: 't1', itemId, requester: null, batchId: 'b1', name: `Line ${n}`, sku: '', productUrl: '', neededBy: null,
  quantity: 1, unitsPerPack: 1, unitPrice: '10', returnedQuantity: 0, expectedQuantity: 1, receivedQuantity: 0, openProblemQuantity: 0, closure: null, status: 'draft', lineC: '10',
  costProvisional: false, separateProvisional: false, costBase: '10', sharedBase: '10', separateBase: '0', totalBase: '10', createdAt: at, updatedAt: at,
  vendorOrderVersion: 1, vendorOrderNumber: 1, problems: [],
});
const order = (over: Partial<VendorOrder> = {}): VendorOrder => ({
  id: 'vo1', number: 1, vendorId: 'v1', vendorName: 'Acme', currency: 'TWD', status: 'draft', owners: [], buyers: [], externalOrderNo: '', placedAt: null, placedBy: null,
  chargedAmountBase: null, expectedDeliveryDate: '', paymentNote: '', teamIds: ['t1'], batchIds: [],
  totals: { linesC: '10', checkoutC: '0', originalC: '10', factor: '1', factorProvisional: false, targetBase: '10', sharedBase: '10', separateBase: '0', netBase: '10', provisional: false, incomplete: [] },
  receivingState: null, accountingState: null, completed: null, cancellation: null, createdBy: 'u1', createdAt: at, updatedAt: at, version: 3,
  lines: [line(1, 'i9')], costEntries: [], restricted: false, otherTeams: null, visibleTotalBase: null, invariantOk: true, ...over,
});

const queued = (n: number, vendorId: string | null, over: Record<string, unknown> = {}) => ({
  ...item(n, { status: 'approved', vendorId, toPurchaseQuantity: 1, ...over }), teamName: 'Robotics', batchNumber: 7, batchTitle: 'Spring', draftQuantity: 0,
});
const group = (vendorId: string | null, vendorName: string, items: unknown[]) => ({ vendorId, vendorName, inactive: false, teamIds: ['t1'], items });
const QUEUE = {
  items: [
    group('v2', 'Beta', [queued(3, 'v2')]),
    group(null, '', [queued(4, null, { vendorName: 'Typed Shop' })]),
    group('v1', 'Acme', [queued(2, 'v1', { neededBy: '2030-05-01' }), queued(1, 'v1', { neededBy: '2030-04-01', sku: 'Q-1' }), queued(9, 'v1')]),
    group('v3', 'Gamma', [queued(5, 'v3')]),
  ],
};

/** One order: adding a line with a stale If-Match is refused; `change` is another person's write; `fail` refuses an item once. */
function server() {
  let current = order();
  const failing = new Set<string>();
  const change = (over: Partial<VendorOrder> = {}) => {
    current = { ...current, ...over, version: current.version + 1 };
  };
  const routes = {
    'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], lookupEnabled: false, emailEnabled: false },
    'GET /me': me({ isPurchaser: true }),
    'GET /teams': { items: [], nextCursor: null },
    'GET /vendors': { items: [], nextCursor: null },
    'GET /users': { items: [], nextCursor: null },
    'GET /audit': { items: [], nextCursor: null },
    'GET /purchasing/queue': QUEUE,
    'GET /vendor-orders/vo1': () => current,
    'POST /vendor-orders/vo1/lines': (body: unknown, _url: URL, headers: Record<string, string>) => {
      const { itemId } = body as { itemId: string };
      if (failing.delete(itemId)) return apiError(500, 'internal');
      if (headers['if-match'] !== `"${current.version}"`) return apiError(412, 'version_conflict');
      change({ lines: [...current.lines, line(current.lines.length + 1, itemId)] });
      return current;
    },
  };
  return { routes, change, fail: (itemId: string) => failing.add(itemId) };
}

const click = async (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const button = (within_: HTMLElement, name: string) => within(within_).getByRole('button', { name }) as HTMLButtonElement;
const rows = (dialog: HTMLElement) => within(dialog).getAllByRole('row');
const listed = (dialog: HTMLElement) => rows(dialog).flatMap((r) => /#\d+ Item (\d+)/.exec(r.textContent ?? '')?.[1] ?? []);
const pick = (dialog: HTMLElement, n: number) => click(within(rows(dialog).find((r) => r.textContent?.includes(`#${n} Item ${n}`))!).getByRole('checkbox'));
const search = (dialog: HTMLElement, value: string) => fireEvent.change(within(dialog).getByLabelText(i18n.t('purchasing:addItems.search')), { target: { value } });
const dialogGone = () => waitFor(() => expect(screen.queryByRole('dialog')?.getAttribute('data-state') ?? 'closed').toBe('closed'));
const otherVendor = () => i18n.t('purchasing:addItems.otherVendor', { vendor: 'Acme' });

async function open() {
  const s = server();
  const r = renderWithHub(<MemoryRouter><VendorOrderView id="vo1" /></MemoryRouter>, s.routes);
  await screen.findByRole('heading', { name: 'VO-1 · Acme' });
  expect(r.calls.some((c) => c.path === '/purchasing/queue')).toBe(false);
  await click(screen.getByRole('button', { name: 'Add items to purchase' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText('#1 Item 1');
  const sent = () => r.calls.filter((c) => c.method === 'POST').map((c) => [(c.body as { itemId: string }).itemId, c.headers['if-match']]);
  return { ...s, ...r, dialog, sent };
}

describe('adding queue items from a draft order', () => {
  it('lists the order\'s vendor first, then unlisted vendors, leaving out items already on the order', async () => {
    const { dialog } = await open();
    expect(listed(dialog)).toEqual(['1', '2', '4', '3', '5']);
    expect(within(dialog).getByText('Typed Shop')).toBeTruthy();
  });

  it('copies a queue item\'s SKU without picking the item', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { dialog } = await open();
    await click(button(dialog, 'Copy Q-1'));
    expect(writeText.mock.calls).toEqual([['Q-1']]);
    expect(within(dialog).queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
    expect(button(dialog, 'Add 0 items').disabled).toBe(true);
  });

  it('keeps what the search hides selected, and sends it with chained versions', async () => {
    const o = await open();
    await pick(o.dialog, 1);
    expect(within(o.dialog).queryByText(otherVendor())).toBeNull();
    search(o.dialog, 'beta');
    expect(listed(o.dialog)).toEqual(['3']);
    await pick(o.dialog, 3);
    expect(within(o.dialog).getByText(otherVendor())).toBeTruthy();
    search(o.dialog, 'nothing like this');
    expect(within(o.dialog).getByText('No items match the search')).toBeTruthy();
    await click(button(o.dialog, 'Add 2 items'));
    await waitFor(() => expect(o.sent()).toEqual([['i1', '"3"'], ['i3', '"4"']]));
    await dialogGone();
  });

  it('retries only the items not added', async () => {
    const o = await open();
    await pick(o.dialog, 1);
    await pick(o.dialog, 2);
    o.fail('i2');
    await click(button(o.dialog, 'Add 2 items'));
    await within(o.dialog).findByText(i18n.t('purchasing:send.notAdded', { names: 'Item 2' }));
    await click(button(o.dialog, 'Add 1 item'));
    await waitFor(() => expect(o.sent()).toEqual([['i1', '"3"'], ['i2', '"4"'], ['i2', '"4"']]));
    await dialogGone();
  });

  it('is locked after a conflict until Load latest', async () => {
    const o = await open();
    await pick(o.dialog, 1);
    o.change();
    await click(button(o.dialog, 'Add 1 item'));
    await within(o.dialog).findByText('This was changed by someone else.');
    expect(button(o.dialog, 'Add 1 item').disabled).toBe(true);
    await click(button(o.dialog, 'Load latest'));
    await waitFor(() => expect(button(o.dialog, 'Add 1 item').disabled).toBe(false));
    await click(button(o.dialog, 'Add 1 item'));
    await waitFor(() => expect(o.sent()).toEqual([['i1', '"3"'], ['i1', '"4"']]));
    await dialogGone();
  });

  it('cannot add once the order is no longer a draft', async () => {
    const o = await open();
    await pick(o.dialog, 1);
    o.change({ status: 'placed' });
    await click(button(o.dialog, 'Add 1 item'));
    await click(await within(o.dialog).findByRole('button', { name: 'Load latest' }));
    await within(o.dialog).findByText(i18n.t('purchasing:addItems.notDraft'));
    expect(button(o.dialog, 'Add 1 item').disabled).toBe(true);
  });
});
