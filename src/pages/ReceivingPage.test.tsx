import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import type { Problem } from '../api/procurementHub/types';
import { resetWrittenVersions } from '../api/versioned';
import { chooseMenuItem, openRowMenu, rowWith } from '../test/dataTable';
import { apiError, me, renderWithHub, type Call } from '../test/fakeApi';
import { ReceivingPage } from './ReceivingPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

const problem: Problem = {
  id: 'p1', vendorOrderLineId: 'vol1', deliveryMatchId: 'm1', quantity: 1, type: 'damaged', note: '', resolution: null, voided: null,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', version: 3, vendorOrderId: 'vo1', vendorOrderNumber: 12, lineNo: 1,
  lineName: 'Motor', teamId: 't1', deliveryId: 'd1', deliveryNumber: 4,
};

/** A problem someone else changes: a write with an older version is refused, a current one is accepted. */
function show(start: Problem) {
  const server = { problem: start, down: false };
  const write = (_body: unknown, _url: URL, headers: Record<string, string>) =>
    headers['if-match'] === `"${server.problem.version}"` ? server.problem : apiError(412, 'version_conflict');
  const router = createMemoryRouter([{ path: '/receiving', element: <ReceivingPage /> }], { initialEntries: ['/receiving'] });
  const view = renderWithHub(<RouterProvider router={router} />, {
    'GET /me': me({ isPurchaser: true }),
    'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false, emailEnabled: false },
    'GET /delivery-lines': { items: [] },
    'GET /vendor-order-lines': { items: [] },
    'GET /problems': (_b: unknown, url: URL) => (server.down
      ? apiError(500, 'internal_error')
      : { items: (url.searchParams.get('status') === 'open') === !server.problem.resolution ? [server.problem] : [] }),
    'POST /problems/p1/resolve': write,
    'POST /problems/p1/unresolve': write,
  });
  return { ...view, server };
}

const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET').map((c) => c.headers['if-match']);
const closed = (dialog: HTMLElement) => waitFor(() => expect(dialog.getAttribute('data-state')).toBe('closed'));
const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole<HTMLButtonElement>('button', { name });

async function conflictThenLoadLatest(dialog: HTMLElement, confirm: string, input: HTMLTextAreaElement) {
  fireEvent.click(button(dialog, confirm));
  const load = await within(dialog).findByRole('button', { name: 'Load latest' });
  expect(input.value).toBe('Cracked');
  expect(button(dialog, confirm).disabled).toBe(true);
  fireEvent.click(load);
  await waitFor(() => expect(button(dialog, confirm).disabled).toBe(false));
  expect(input.value).toBe('Cracked');
  fireEvent.click(button(dialog, confirm));
  await closed(dialog);
}

describe('ReceivingPage after someone else changed a problem', () => {
  it('settle: locks, keeps the input, and after Load latest sends the new version', async () => {
    const { calls, server } = show(problem);
    await screen.findByRole('link', { name: 'VO-12 #1 Motor' });
    await openRowMenu(rowWith('Motor'));
    await chooseMenuItem('Settle problem');
    const dialog = await screen.findByRole('dialog');
    const note = within(dialog).getByLabelText<HTMLTextAreaElement>('Note');
    fireEvent.change(note, { target: { value: 'Cracked' } });
    server.problem = { ...problem, version: 7 };
    await conflictThenLoadLatest(dialog, 'Settle problem', note);
    expect(writes(calls)).toEqual(['"3"', '"7"']);
  });

  it('undo settlement: locks, keeps the reason, and after Load latest sends the new version', async () => {
    const settled: Problem = { ...problem, resolution: { action: 'accept', note: '', by: 'u1', at: problem.createdAt } as Problem['resolution'] };
    const { calls, server } = show(settled);
    fireEvent.click(await screen.findByRole('tab', { name: 'Resolved' }));
    await screen.findByRole('link', { name: 'VO-12 #1 Motor' });
    await openRowMenu(rowWith('Motor'));
    await chooseMenuItem('Undo settlement');
    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByLabelText<HTMLTextAreaElement>('Reason', { exact: false });
    fireEvent.change(reason, { target: { value: 'Cracked' } });
    server.problem = { ...settled, version: 7 };
    await conflictThenLoadLatest(dialog, 'Undo settlement', reason);
    expect(writes(calls)).toEqual(['"3"', '"7"']);
  });
});

describe('ReceivingPage when a refetch of the problems fails', () => {
  it('keeps the table and the open dialog, with the error', async () => {
    const { qc, server } = show(problem);
    await screen.findByRole('link', { name: 'VO-12 #1 Motor' });
    await openRowMenu(rowWith('Motor'));
    await chooseMenuItem('Settle problem');
    const note = within(await screen.findByRole('dialog')).getByLabelText<HTMLTextAreaElement>('Note');
    fireEvent.change(note, { target: { value: 'Cracked' } });
    server.down = true;
    await act(async () => { await qc.invalidateQueries(); });
    expect(await screen.findByRole('alert', { hidden: true })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'VO-12 #1 Motor', hidden: true })).toBeTruthy();
    expect(note.isConnected).toBe(true);
    expect(note.value).toBe('Cracked');
  });
});

describe('ReceivingPage closing a short line', () => {
  it('shows the pack size beside the counts, which are packs', async () => {
    const line = { id: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, lineNo: 1, name: 'Motor', unitsPerPack: 30, receivedQuantity: 1, expectedQuantity: 3, vendorOrderVersion: 3 };
    const router = createMemoryRouter([{ path: '/receiving', element: <ReceivingPage /> }], { initialEntries: ['/receiving'] });
    renderWithHub(<RouterProvider router={router} />, {
      'GET /me': me({ isPurchaser: true }),
      'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false, emailEnabled: false },
      'GET /delivery-lines': { items: [] },
      'GET /problems': { items: [] },
      'GET /vendor-order-lines': { items: [line] },
    });
    expect(await screen.findByText('pack of 30')).toBeTruthy();
  });

  it("sends the order's version; after a conflict it locks, keeps the reason, and after Load latest sends the new one", async () => {
    const line = { id: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, lineNo: 1, name: 'Motor', receivedQuantity: 1, expectedQuantity: 3, vendorOrderVersion: 3 };
    const server = { version: 3 };
    const order = () => ({ id: 'vo1', version: server.version, lines: [line] });
    const router = createMemoryRouter([{ path: '/receiving', element: <ReceivingPage /> }], { initialEntries: ['/receiving'] });
    const { calls } = renderWithHub(<RouterProvider router={router} />, {
      'GET /me': me({ isPurchaser: true }),
      'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false, emailEnabled: false },
      'GET /delivery-lines': { items: [] },
      'GET /problems': { items: [] },
      'GET /vendor-order-lines': { items: [line] },
      'GET /vendor-orders/vo1': order,
      'POST /vendor-order-lines/vol1/close': (_b: unknown, _u: URL, headers: Record<string, string>) =>
        headers['if-match'] === `"${server.version}"` ? order() : apiError(412, 'version_conflict'),
    });
    await screen.findByRole('link', { name: 'VO-12 #1 Motor' });
    await openRowMenu(rowWith('Motor'));
    await chooseMenuItem('Close the missing quantity');
    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByLabelText<HTMLTextAreaElement>('Reason', { exact: false });
    fireEvent.change(reason, { target: { value: 'Cracked' } });
    server.version = 7;
    await conflictThenLoadLatest(dialog, 'Close line', reason);
    expect(writes(calls)).toEqual(['"3"', '"7"']);
  });

  it('sends the version of the row the user decided on, not of the order as it is when clicking', async () => {
    const line = { id: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, lineNo: 1, name: 'Motor', receivedQuantity: 1, expectedQuantity: 3, vendorOrderVersion: 3 };
    const order = { id: 'vo1', version: 7, lines: [line] };
    const router = createMemoryRouter([{ path: '/receiving', element: <ReceivingPage /> }], { initialEntries: ['/receiving'] });
    const { calls } = renderWithHub(<RouterProvider router={router} />, {
      'GET /me': me({ isPurchaser: true }),
      'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false, emailEnabled: false },
      'GET /delivery-lines': { items: [] },
      'GET /problems': { items: [] },
      'GET /vendor-order-lines': { items: [line] },
      'GET /vendor-orders/vo1': order,
      'POST /vendor-order-lines/vol1/close': apiError(412, 'version_conflict'),
    });
    await screen.findByRole('link', { name: 'VO-12 #1 Motor' });
    await openRowMenu(rowWith('Motor'));
    await chooseMenuItem('Close the missing quantity');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason', { exact: false }), { target: { value: 'Gone' } });
    fireEvent.click(button(dialog, 'Close line'));
    await within(dialog).findByRole('button', { name: 'Load latest' });
    expect(writes(calls)).toEqual(['"3"']);
    expect(calls.some((c) => c.path === '/vendor-orders/vo1')).toBe(false);
  });
});
