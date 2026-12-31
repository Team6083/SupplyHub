import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { Candidate, Delivery, DeliveryLine } from '../../api/procurementHub/types';
import { resetWrittenVersions } from '../../api/versioned';
import { apiError, me, renderWithHub, type Call } from '../../test/fakeApi';
import { DeliveryView } from './DeliveryView';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

const at = '2026-01-01T00:00:00Z';
const line = (over: Partial<DeliveryLine> = {}): DeliveryLine => ({
  id: 'dl1', deliveryId: 'd1', lineNo: 1, name: 'Motor', sku: 'M-1', goodQuantity: 3, problemQuantity: 1, problemType: 'damaged', problemNote: '',
  noMatch: null, matchState: 'unmatched', deliveryNumber: 4, deliveryVersion: 5, receivedAt: '2026-01-01', source: 'WCP', matches: [],
  matchedGoodQuantity: 0, matchedProblemQuantity: 0, ...over,
});
const delivery = (over: Partial<Delivery> = {}): Delivery => ({
  id: 'd1', number: 4, receivedAt: '2026-01-01', source: 'WCP', note: '', vendorOrders: [], voided: null, createdBy: 'u1', createdAt: at, updatedAt: at, version: 5, lines: [line()], ...over,
});
const candidate: Candidate = {
  vendorOrderLineId: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, vendorName: 'WCP', placedAt: at, lineNo: 1, name: 'Motor', sku: 'M-1',
  quantity: 3, unitsPerPack: 30, receivedQuantity: 0, capacity: 3, matchedBy: 'sku', score: 1, suggestedGoodQuantity: 3, suggestedProblemQuantity: 0,
};

function show() {
  const router = createMemoryRouter([{ path: '/deliveries/:id', element: <DeliveryView id="d1" /> }], { initialEntries: ['/deliveries/d1'] });
  const matched = delivery({
    version: 6,
    lines: [line({ matchState: 'partial', matchedGoodQuantity: 3, matches: [{ id: 'm1', vendorOrderLineId: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, lineNo: 1, lineName: 'Motor', unitsPerPack: 30, goodQuantity: 3, problemQuantity: 0, problemId: null }] })],
  });
  // The page is refetched after the write (useHubMutation), so the fake keeps what was saved.
  let saved = false;
  return renderWithHub(<RouterProvider router={router} />, {
    'GET /me': me({ isReceiver: true }),
    'GET /deliveries/d1': () => (saved ? matched : delivery()),
    'GET /delivery-lines/dl1/suggestions': { items: [candidate] },
    'PUT /delivery-lines/dl1/matches': () => {
      saved = true;
      return matched;
    },
  });
}

describe('DeliveryView match flow', () => {
  it('opens on the suggested split, warns about over-delivery and saves clamped matches with the delivery version', async () => {
    const { calls } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Match' }));
    const dialog = await screen.findByRole('dialog');
    const good = await within(dialog).findByLabelText('Good units for VO-12 line #1');
    const problem = within(dialog).getByLabelText('Problem units for VO-12 line #1');
    expect((good as HTMLInputElement).value).toBe('3');
    // What is counted here are packs.
    expect(within(dialog).getByText('pack of 30')).toBeTruthy();
    expect((problem as HTMLInputElement).value).toBe('0');

    // The damaged unit does not fit: a hint, not an error, and the shortcut to mark the rest.
    fireEvent.change(problem, { target: { value: '1' } });
    expect(within(dialog).getByText('This line lacks only 3; the extra 1 will stay pending.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save, rest not needed' })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save matches' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.path).toBe('/delivery-lines/dl1/matches');
    expect(put.body).toEqual({ matches: [{ vendorOrderLineId: 'vol1', goodQuantity: 3, problemQuantity: 0 }] });
    expect(put.headers['if-match']).toBe('"5"');

    expect(await screen.findByRole('link', { name: 'VO-12 #1 Motor' })).toBeTruthy();
    expect(screen.getByText(/1 still pending/)).toBeTruthy();
    expect(screen.getByText(/· pack of 30/)).toBeTruthy();
  });
});

/** A delivery someone else changes: a write with an older version is refused, a current one is accepted. */
function showChanging(start: Delivery, candidates: () => Candidate[] = () => [candidate]) {
  const server = { delivery: start };
  const write = (_body: unknown, _url: URL, headers: Record<string, string>) =>
    headers['if-match'] === `"${server.delivery.version}"` ? server.delivery : apiError(412, 'version_conflict');
  const router = createMemoryRouter([{ path: '/deliveries/:id', element: <DeliveryView id="d1" /> }], { initialEntries: ['/deliveries/d1'] });
  const view = renderWithHub(<RouterProvider router={router} />, {
    'GET /me': me({ isReceiver: true }),
    'GET /deliveries/d1': () => server.delivery,
    'GET /delivery-lines/dl1/suggestions': () => ({ items: candidates() }),
    'PUT /delivery-lines/dl1/matches': write,
    'POST /delivery-lines/dl1/no-match': write,
    'POST /delivery-lines/dl1/no-match/undo': write,
    'POST /deliveries/d1/void': write,
    'PUT /deliveries/d1/vendor-orders': write,
    'GET /vendor-orders': (_b: unknown, url: URL) => ({
      items: url.searchParams.get('receivingState') === 'none' ? [13, 14].map((n) => ({ id: `vo${n}`, number: n, vendorName: 'WCP', externalOrderNo: '' })) : [],
      nextCursor: null,
    }),
  });
  return { ...view, server };
}

const closed = (dialog: HTMLElement) => waitFor(() => expect(dialog.getAttribute('data-state')).toBe('closed'));
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');
const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole<HTMLButtonElement>('button', { name });
const loadLatest = async (dialog: HTMLElement) => fireEvent.click(await within(dialog).findByRole('button', { name: 'Load latest' }));

describe('DeliveryView after someone else changed the delivery', () => {
  it('match: locks, keeps the input, Load latest refills it and the next save sends the new version', async () => {
    let suggested = 3;
    const { calls, server } = showChanging(delivery(), () => [{ ...candidate, suggestedGoodQuantity: suggested }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Match' }));
    const dialog = await screen.findByRole('dialog');
    const good = () => within(dialog).getByLabelText<HTMLInputElement>('Good units for VO-12 line #1');
    await within(dialog).findByLabelText('Good units for VO-12 line #1');
    fireEvent.change(good(), { target: { value: '1' } });
    server.delivery = delivery({ version: 7 });
    suggested = 2;
    fireEvent.click(button(dialog, 'Save matches'));
    await within(dialog).findByRole('button', { name: 'Load latest' });
    expect(writes(calls)[0]?.headers['if-match']).toBe('"5"');
    expect(good().value).toBe('1');
    expect(button(dialog, 'Save matches').disabled).toBe(true);

    await loadLatest(dialog);
    await waitFor(() => expect(good().value).toBe('2'));
    expect(button(dialog, 'Save matches').disabled).toBe(false);
    fireEvent.click(button(dialog, 'Save matches'));
    await closed(dialog);
    expect(writes(calls)[1]?.headers['if-match']).toBe('"7"');
  });

  it.each([
    ['Mark no match needed', 'Reason', delivery(), '/delivery-lines/dl1/no-match'],
    ['Undo no match needed', 'Reason', delivery({ lines: [line({ matchState: 'not_needed', noMatch: { reason: 'Gift', by: 'u1', at } })] }), '/delivery-lines/dl1/no-match/undo'],
    ['Void delivery', 'Reason', delivery(), '/deliveries/d1/void'],
  ])('%s: locks, keeps the reason, and after Load latest sends the new version', async (action, label, start, path) => {
    const { calls, server } = showChanging(start);
    fireEvent.click(await screen.findByRole('button', { name: action }));
    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByLabelText<HTMLTextAreaElement>(label, { exact: false });
    fireEvent.change(reason, { target: { value: 'Extra' } });
    server.delivery = { ...start, version: 7 };
    fireEvent.click(button(dialog, action));
    await within(dialog).findByRole('button', { name: 'Load latest' });
    expect(reason.value).toBe('Extra');
    expect(button(dialog, action).disabled).toBe(true);

    await loadLatest(dialog);
    await waitFor(() => expect(button(dialog, action).disabled).toBe(false));
    fireEvent.click(button(dialog, action));
    await closed(dialog);
    expect(writes(calls).map((c) => [c.path, c.headers['if-match']])).toEqual([[path, '"5"'], [path, '"7"']]);
  });

  it('keeps the page and the typed reason when a refetch fails', async () => {
    const { server, qc } = showChanging(delivery());
    fireEvent.click(await screen.findByRole('button', { name: 'Void delivery' }));
    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByLabelText<HTMLTextAreaElement>('Reason', { exact: false });
    fireEvent.change(reason, { target: { value: 'Twice' } });
    server.delivery = apiError(500, 'internal') as never;
    await act(() => qc.invalidateQueries());
    expect(await screen.findByRole('alert', { hidden: true })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'DL-4', hidden: true })).toBeTruthy();
    expect(reason.isConnected).toBe(true);
    expect(reason.value).toBe('Twice');
  });

  it('closing a locked dialog releases the lock', async () => {
    const { server } = showChanging(delivery());
    fireEvent.click(await screen.findByRole('button', { name: 'Void delivery' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason', { exact: false }), { target: { value: 'Twice' } });
    server.delivery = delivery({ version: 7 });
    fireEvent.click(button(dialog, 'Void delivery'));
    await within(dialog).findByRole('button', { name: 'Load latest' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await closed(dialog);
    fireEvent.click(screen.getByRole('button', { name: 'Mark no match needed' }));
    const next = await screen.findByRole('dialog', { name: 'Mark no match needed' });
    expect(within(next).queryByRole('button', { name: 'Load latest' })).toBeNull();
    expect(button(next, 'Mark no match needed').disabled).toBe(false);
  });
});

describe('DeliveryView saving matches and marking the rest', () => {
  it('does not report a conflict on the retry when only the second request failed', async () => {
    let version = 5;
    let failMark = true;
    const current = () => delivery({ version, lines: [line({ matchState: version > 5 ? 'partial' : 'unmatched' })] });
    const router = createMemoryRouter([{ path: '/deliveries/:id', element: <DeliveryView id="d1" /> }], { initialEntries: ['/deliveries/d1'] });
    const { calls } = renderWithHub(<RouterProvider router={router} />, {
      'GET /me': me({ isReceiver: true }),
      'GET /deliveries/d1': current,
      'GET /delivery-lines/dl1/suggestions': { items: [candidate] },
      'PUT /delivery-lines/dl1/matches': (_b: unknown, _u: URL, headers: Record<string, string>) => {
        if (headers['if-match'] !== `"${version}"`) return apiError(412, 'version_conflict');
        version += 1;
        return current();
      },
      'POST /delivery-lines/dl1/no-match': () => {
        if (failMark) return apiError(500, 'internal');
        version += 1;
        return current();
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Match' }));
    const dialog = await screen.findByRole('dialog');
    // The damaged unit does not fit the order line, which offers marking the rest.
    fireEvent.change(await within(dialog).findByLabelText('Problem units for VO-12 line #1'), { target: { value: '1' } });
    fireEvent.click(button(dialog, 'Save, rest not needed'));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/no-match'))).toBe(true));
    await waitFor(() => expect(button(dialog, 'Save, rest not needed').disabled).toBe(false));
    failMark = false;
    fireEvent.click(button(dialog, 'Save, rest not needed'));
    await closed(dialog);
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.headers['if-match'])).toEqual(['"5"', '"6"']);
  });
});

describe('DeliveryView vendor orders', () => {
  const chosen = (n: number) => ({ id: `vo${n}`, number: n, vendorName: 'WCP' });
  const change = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Change vendor orders' }));
    return screen.findByRole('dialog');
  };
  const box = (dialog: HTMLElement, n: number) => within(dialog).findByRole<HTMLInputElement>('checkbox', { name: new RegExp(`VO-${n}`) });

  it('links the chosen orders, keeping one that is no longer open, and saves the new choice', async () => {
    const { calls } = showChanging(delivery({ vendorOrders: [chosen(12)] }));
    expect((await screen.findByRole('link', { name: 'VO-12 · WCP' })).getAttribute('href')).toBe('/vendor-orders/vo12');
    const dialog = await change();
    fireEvent.click(await box(dialog, 13));
    expect((await box(dialog, 12)).checked).toBe(true);
    fireEvent.click(button(dialog, 'Save orders'));
    await closed(dialog);
    expect(writes(calls).map((c) => [c.path, c.body, c.headers['if-match']])).toEqual([['/deliveries/d1/vendor-orders', { vendorOrderIds: ['vo12', 'vo13'] }, '"5"']]);
  });

  it('locks after a conflict and Load latest replaces the choice and the version', async () => {
    const { calls, server } = showChanging(delivery());
    const dialog = await change();
    fireEvent.click(await box(dialog, 13));
    server.delivery = delivery({ version: 7, vendorOrders: [chosen(14)] });
    fireEvent.click(button(dialog, 'Save orders'));
    await within(dialog).findByRole('button', { name: 'Load latest' });
    expect((await box(dialog, 13)).checked).toBe(true);
    expect(button(dialog, 'Save orders').disabled).toBe(true);

    await loadLatest(dialog);
    await waitFor(() => expect(button(dialog, 'Save orders').disabled).toBe(false));
    expect((await box(dialog, 13)).checked).toBe(false);
    expect((await box(dialog, 14)).checked).toBe(true);
    fireEvent.click(button(dialog, 'Save orders'));
    await closed(dialog);
    expect(writes(calls)[1]?.body).toEqual({ vendorOrderIds: ['vo14'] });
    expect(writes(calls)[1]?.headers['if-match']).toBe('"7"');
  });

  it.each([
    ['a system admin', { isSystemAdmin: true }, delivery()],
    ['a voided delivery', { isReceiver: true }, delivery({ voided: { reason: 'Twice', by: 'u1', at } })],
  ])('offers no change to %s', async (_name, roles, shown) => {
    const router = createMemoryRouter([{ path: '/deliveries/:id', element: <DeliveryView id="d1" /> }], { initialEntries: ['/deliveries/d1'] });
    renderWithHub(<RouterProvider router={router} />, { 'GET /me': me(roles), 'GET /deliveries/d1': shown });
    await screen.findByRole('heading', { name: 'DL-4' });
    expect(screen.queryByRole('button', { name: 'Change vendor orders' })).toBeNull();
  });
});
