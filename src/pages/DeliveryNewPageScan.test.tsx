import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { draftKey } from '../features/receiving/deliveryDraft';
import i18n from '../i18n';
import { apiError, me, renderWithHub, renderWithScan, type Routes } from '../test/fakeApi';
import { DeliveryNewPage } from './DeliveryNewPage';

beforeAll(() => {
  void i18n.changeLanguage('en');
});
beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** Closed `daysAgo` days ago, so it stays inside the list's window whenever the test runs. */
const job = (id: string, name: string, daysAgo: number) => ({ id, name, closedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), status: 'closed' });
const line = (over: Record<string, unknown>) => ({ lineKey: 'k', lineType: 'sku', location: null, sku: 'SRV-1', displayName: 'Servo', quantity: 2, barcodes: [], unknownReason: null, ...over });
const unknown = (code: string) =>
  line({ lineKey: code, lineType: 'unknown', sku: null, displayName: '', quantity: 1, barcodes: [{ barcode: code, convertedCode: code }], unknownReason: 'unmapped' });

const routes: Routes = {
  'GET /me': me({ isReceiver: true }),
  'GET /purchasing/match-candidates': { items: [] },
  'GET /deliveries': { items: [], nextCursor: null },
  'POST /deliveries': { id: 'd1' },
  'scantally GET /jobs': { jobs: [job('j-old', 'Older shelf', 30), job('j-new', 'Newer box', 2)], nextCursor: null },
  'GET /jobs/j-new/summary': { frozen: true, lines: [line({ quantity: 2 }), line({ location: 'L2', quantity: 3 }), unknown('471000'), unknown('471999'), line({ sku: 'NONE', quantity: 0 })] },
};

function open(extra: Routes = {}, render = renderWithScan) {
  const router = createMemoryRouter(
    [
      { path: '/deliveries/new', element: <DeliveryNewPage /> },
      { path: '/deliveries/:id', element: <p>Delivery page</p> },
    ],
    { initialEntries: ['/deliveries/new'] },
  );
  return render(<RouterProvider router={router} />, { ...routes, ...extra });
}

const action = () => screen.findByRole('button', { name: 'Fill from scan results' });
const openDialog = async () => {
  fireEvent.click(await action());
  return screen.findByRole('dialog');
};
const pick = async (dialog: HTMLElement, name = /Newer box/) => fireEvent.click(await within(dialog).findByRole('button', { name }));
const apply = async (dialog: HTMLElement) => {
  const button = within(dialog).getByRole('button', { name: 'Add to the form' }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await closed(dialog);
};
/** jsdom never ends the exit animation, so a closed dialog stays in the document, marked closed. */
const closed = (dialog: HTMLElement) => waitFor(() => expect(dialog.getAttribute('data-state')).toBe('closed'));
const inLine = (n: number, label: string) => within(screen.getByRole('region', { name: `Line ${n}` })).getByRole('textbox', { name: label }) as HTMLInputElement;
const note = () => screen.getByRole('textbox', { name: 'Note' }) as HTMLInputElement;

describe('filling a new delivery from scan results', () => {
  it('lists finished jobs newest first, fills the form from the picked one and keeps it in the draft', async () => {
    const { calls } = open();
    const dialog = await openDialog();
    await within(dialog).findByRole('button', { name: /Newer box/ });
    const names = within(dialog).getAllByRole('button').map((b) => b.textContent).filter((s) => /box|shelf/.test(s ?? ''));
    expect(names[0]).toContain('Newer box');
    expect(names[1]).toContain('Older shelf');

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search by name' }), { target: { value: 'shelf' } });
    expect(within(dialog).queryByRole('button', { name: /Newer box/ })).toBeNull();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search by name' }), { target: { value: '' } });

    await pick(dialog);
    await within(dialog).findByText('NONE: 0');
    expect(within(dialog).getByText('Quantity 5')).toBeTruthy();
    await apply(dialog);

    expect([inLine(1, 'SKU').value, inLine(1, 'Name').value, inLine(1, 'Good quantity').value]).toEqual(['SRV-1', 'Servo', '5']);
    expect([inLine(2, 'SKU').value, inLine(2, 'Name').value]).toEqual(['', '471000']);
    expect(inLine(3, 'Name').value).toBe('471999');
    expect(screen.queryByRole('region', { name: 'Line 4' })).toBeNull();
    expect(note().value).toBe('Scan results: Newer box (j-new)');
    await waitFor(() => expect(localStorage.getItem(draftKey('u1'))).toContain('471999'));

    expect(calls.find((c) => c.service === 'scantally' && c.query.get('status') === 'closed')?.query.get('updatedSince')).toBeTruthy();
    expect(calls.find((c) => c.path === '/deliveries')?.query.get('q')).toBe('j-new');
    expect(calls.filter((c) => c.service === 'scantally').every((c) => c.method === 'GET')).toBe(true);
  });

  it('puts scanned quantities on the lines of the chosen orders instead of adding them twice', async () => {
    localStorage.setItem(draftKey('u1'), JSON.stringify({
      v: 1, receivedAt: '2026-11-30', source: '', note: '', orders: [{ id: 'vo1', number: 12, vendorName: 'Acme' }],
      lines: [{ sku: '', name: '', good: '1', problem: '0', problemType: '', problemNote: '', chosen: [] }],
    }));
    const offered = {
      vendorOrderLineId: 'vol1', vendorOrderId: 'vo1', vendorOrderNumber: 12, vendorName: 'Acme', placedAt: null, lineNo: 1, name: 'Servo', sku: 'SRV-1',
      quantity: 3, unitsPerPack: 1, receivedQuantity: 0, capacity: 3, matchedBy: 'order', score: 0, suggestedGoodQuantity: 0, suggestedProblemQuantity: 0,
    };
    const { calls } = open({ 'GET /purchasing/match-candidates': (_b: unknown, url: URL) => ({ items: url.searchParams.has('sku') || url.searchParams.has('name') ? [] : [offered] }) });
    const row = () => screen.getByRole('textbox', { name: 'Received from VO-12 #1' }) as HTMLInputElement;
    await screen.findByRole('textbox', { name: 'Received from VO-12 #1' });
    const dialog = await openDialog();
    await pick(dialog);
    await apply(dialog);

    expect(row().value).toBe('5');
    expect([inLine(1, 'Name').value, inLine(2, 'Name').value]).toEqual(['471000', '471999']);
    expect(screen.queryByRole('region', { name: 'Line 3' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
    const body = calls.find((c) => c.method === 'POST')?.body as { lines: { sku: string; goodQuantity: number; matches?: unknown }[] };
    expect(body.lines.map((l) => [l.sku, l.goodQuantity])).toEqual([['SRV-1', 5], ['', 1], ['', 1]]);
    expect(body.lines[0]?.matches).toEqual([{ vendorOrderLineId: 'vol1', goodQuantity: 3, problemQuantity: 0 }]);
  });

  it('leaves out unchecked barcodes and appends after what was typed', async () => {
    open();
    await action();
    fireEvent.change(inLine(1, 'Name'), { target: { value: 'Glue' } });
    fireEvent.change(note(), { target: { value: 'left at the door' } });
    const dialog = await openDialog();
    await pick(dialog);
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /471999/ }));
    await apply(dialog);

    expect(inLine(1, 'Name').value).toBe('Glue');
    expect(inLine(2, 'SKU').value).toBe('SRV-1');
    expect(inLine(3, 'Name').value).toBe('471000');
    expect(screen.queryByRole('region', { name: 'Line 4' })).toBeNull();
    expect(note().value).toBe('left at the door; Scan results: Newer box (j-new)');
  });

  it('warns about a job already in the form or already registered, without blocking', async () => {
    open({ 'GET /deliveries': { items: [{ id: 'd9', number: 9 }], nextCursor: null } });
    let dialog = await openDialog();
    await pick(dialog);
    expect((await within(dialog).findByRole('link', { name: 'DL-9' })).getAttribute('href')).toBe('/deliveries/d9');
    expect(within(dialog).queryByText(/already in this form/)).toBeNull();
    await apply(dialog);

    dialog = await openDialog();
    await pick(dialog);
    await within(dialog).findByText(/already in this form/);
    await apply(dialog);
    expect(screen.getByRole('region', { name: 'Line 6' })).toBeTruthy();
  });

  it('counts the form and the chosen items against 200 lines, and lets any item be left for another delivery', async () => {
    const items = Array.from({ length: 200 }, (_, i) => line({ lineKey: `sku:S${i}`, sku: `S${i}`, displayName: '' }));
    open({ 'GET /jobs/j-new/summary': { frozen: true, lines: items } });
    await action();
    fireEvent.change(inLine(1, 'Name'), { target: { value: 'Glue' } });
    const dialog = await openDialog();
    await pick(dialog);
    await within(dialog).findByText(/201 lines/);
    const add = () => within(dialog).getByRole('button', { name: 'Add to the form' }) as HTMLButtonElement;
    expect(add().disabled).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Select none' }));
    expect(within(dialog).queryByText(/201 lines/)).toBeNull();
    expect(add().disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select all' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /^S7\D/ }));
    await waitFor(() => expect(add().disabled).toBe(false));
    expect(within(dialog).queryByText(/201 lines/)).toBeNull();
  }, 30_000);

  it('offers nothing from an earlier answer when asking for the results again fails', async () => {
    let fail = false;
    open({ 'GET /jobs/j-new/summary': () => (fail ? apiError(500, 'internal') : { frozen: true, lines: [line({})] }) });
    const dialog = await openDialog();
    await pick(dialog);
    await within(dialog).findByText('Servo');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose another' }));
    fail = true;
    await pick(dialog);
    await within(dialog).findByRole('alert');
    expect(within(dialog).queryByText('Servo')).toBeNull();
    expect((within(dialog).getByRole('button', { name: 'Add to the form' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so when there are no finished jobs', async () => {
    open({ 'scantally GET /jobs': { jobs: [], nextCursor: null } });
    const dialog = await openDialog();
    await within(dialog).findByText(/No finished scan results in the last 90 days/);
  });

  it('adds nothing from a job that is no longer finished', async () => {
    open({ 'GET /jobs/j-new/summary': { frozen: false, lines: [line({})] } });
    const dialog = await openDialog();
    await pick(dialog);
    await within(dialog).findByText(/no longer finished/);
    expect((within(dialog).getByRole('button', { name: 'Add to the form' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('has no button and sends nothing when the deployment does not configure it', async () => {
    const { calls } = open({}, renderWithHub);
    await screen.findByRole('button', { name: 'Save box' });
    expect(screen.queryByRole('button', { name: 'Fill from scan results' })).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/jobs'))).toBe(false);
  });

  it('has no button for a user the service denies', async () => {
    const { calls, qc } = open({ 'scantally GET /jobs': apiError(403, 'missing_role') });
    await screen.findByRole('button', { name: 'Save box' });
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs')).toBe(true));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByRole('button', { name: 'Fill from scan results' })).toBeNull();
  });

  it('shows a refused token in the dialog', async () => {
    open({ 'scantally GET /jobs': apiError(401, 'unauthenticated') });
    const dialog = await openDialog();
    await within(dialog).findByText(/did not accept your sign-in/);
  });

  it('shows a network failure with a retry and leaves the form usable by hand', async () => {
    const { calls } = open({
      'scantally GET /jobs': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const dialog = await openDialog();
    await within(dialog).findByRole('alert');
    const before = calls.filter((c) => c.path === '/jobs').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/jobs').length).toBeGreaterThan(before));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await closed(dialog);

    fireEvent.change(inLine(1, 'SKU'), { target: { value: 'X-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save box' }));
    await screen.findByText('Delivery page');
  });
});
