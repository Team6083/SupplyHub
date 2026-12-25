import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toaster } from '@team6083/ui';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resetWrittenVersions } from '../../api/versioned';
import i18n from '../../i18n';
import { chooseMenuItem, openRowMenu, rowWith, selectionBar } from '../../test/dataTable';
import { apiError, batch, item, renderWithHub, team, type Routes } from '../../test/fakeApi';
import { ItemsTab } from './ItemsTab';
import { callerFor } from './rules';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
  vi.restoreAllMocks();
});

const member = callerFor({ id: 'u1', isSystemAdmin: false, isPurchaser: false, isReceiver: false, memberships: [{ teamId: 't1', role: 'member' }] as never }, 't1');
const source = batch({ status: 'collecting' });
const others = [
  source,
  batch({ id: 'b2', number: 8, title: 'Open one', status: 'collecting' }),
  batch({ id: 'b3', number: 9, title: 'Their proposal', status: 'proposed', createdBy: 'u2' }),
  batch({ id: 'b4', number: null, title: 'My draft', status: 'proposal_draft', createdBy: 'u1' }),
];
const listing = (all: typeof others) => (_body: unknown, url: URL) => ({ items: all.filter((b) => b.status === url.searchParams.get('status')), nextCursor: null });
const answer = { batch: others[1], items: [item(1, { batchId: 'b2', version: 2 })] };
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });

function show(items: ReturnType<typeof item>[], routes: Routes) {
  return renderWithHub(
    <ItemsTab batch={source} team={team()} caller={member} items={items} nameOf={() => 'Alice'} defaultSubgroupId="g1" />,
    { 'GET /batches': listing(others), ...routes },
    (c) => <MemoryRouter>{c}</MemoryRouter>,
  );
}

async function openFromRow(name: string) {
  await openRowMenu(rowWith(name));
  await chooseMenuItem('Move to another batch');
  return screen.findByRole('dialog', { name: 'Move to another batch' });
}

describe('moving items', () => {
  it('lists the batches that take the item and sends it with its version', async () => {
    const success = vi.spyOn(toaster, 'success');
    const { calls } = show([item(1, { name: 'Wheel', version: 3 })], { 'POST /batches/b1/items/move': answer });
    const dialog = await openFromRow('Wheel');
    const target = await within(dialog).findByRole('combobox', { name: /^Move to/ });
    expect(within(target).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a batch', '#8 Open one (Collecting)', 'My draft (Proposal draft)', 'New batch']);
    const submit = within(dialog).getByRole('button', { name: 'Move 1 item' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(target, { target: { value: 'b2' } });
    await click(submit);
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ items: [{ itemId: 'i1', version: 3 }], targetBatchId: 'b2' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Moved 1 item', description: '#8 Open one' })));
  });

  it('says which of the selected items stay, and drops only the moved ones from the selection', async () => {
    const { calls } = show([item(1, { name: 'Wheel' }), item(2, { name: 'Gear', requesterId: 'u2' })], { 'POST /batches/b1/items/move': answer });
    for (const box of screen.getAllByRole('checkbox', { name: 'Select row' })) await click(box);
    expect(within(selectionBar()!).getByText('1 of 2 can be moved')).toBeTruthy();
    await click(within(selectionBar()!).getByRole('button', { name: 'Move to another batch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move to another batch' });
    expect(within(dialog).getByText('#2 Gear — requested by someone else')).toBeTruthy();
    fireEvent.change(await within(dialog).findByRole('combobox', { name: /^Move to/ }), { target: { value: 'b2' } });
    await click(within(dialog).getByRole('button', { name: 'Move 1 item' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ items: [{ itemId: 'i1', version: 1 }], targetBatchId: 'b2' }));
    expect(await screen.findByText('None of the selected items can be moved')).toBeTruthy();
  });

  it('goes straight to a new batch when none can take the items', async () => {
    const { calls } = show([item(1, { name: 'Wheel' })], { 'GET /batches': listing([source]), 'POST /batches/b1/items/move': answer });
    const dialog = await openFromRow('Wheel');
    fireEvent.change(await within(dialog).findByRole('textbox', { name: /^Title/ }), { target: { value: ' Next order ' } });
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    await click(within(dialog).getByRole('button', { name: 'Move 1 item' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ items: [{ itemId: 'i1', version: 1 }], newBatch: { title: 'Next order', description: '', propose: true } }));
  });

  it('after a conflict names the stale item and waits for Load latest before sending the new version', async () => {
    let posts = 0;
    const { calls } = show([item(1, { name: 'Wheel' })], {
      'POST /batches/b1/items/move': () => (posts++ === 0 ? apiError(412, 'version_conflict', { items: [{ itemId: 'i1', stale: true }] }) : answer),
      'GET /batches/b1/items': { items: [item(1, { name: 'Wheel', version: 4 })] },
    });
    const dialog = await openFromRow('Wheel');
    fireEvent.change(await within(dialog).findByRole('combobox', { name: /^Move to/ }), { target: { value: 'b2' } });
    const submit = () => within(dialog).getByRole('button', { name: 'Move 1 item' }) as HTMLButtonElement;
    await click(submit());
    expect(await within(dialog).findByText('Nothing was moved: these items were changed by someone else after you loaded them.')).toBeTruthy();
    expect(submit().disabled).toBe(true);
    await click(within(dialog).getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(submit().disabled).toBe(false));
    expect(posts).toBe(1);
    await click(submit());
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { items: [{ itemId: 'i1', version: 1 }], targetBatchId: 'b2' },
      { items: [{ itemId: 'i1', version: 4 }], targetBatchId: 'b2' },
    ]));
  });
});
