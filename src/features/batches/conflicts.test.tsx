/** Decision: after a version conflict every write of a batch or item stays off until Load latest, then sends the new version. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { resetWrittenVersions } from '../../api/versioned';
import i18n from '../../i18n';
import { chooseMenuItem, openRowMenu, rowWith } from '../../test/dataTable';
import { apiError, batch, item, renderWithHub, team, type Call } from '../../test/fakeApi';
import { BatchActions } from './BatchActions';
import { EditBatchModal } from './EditBatchModal';
import { ItemFormModal } from './ItemFormModal';
import { ItemsTab } from './ItemsTab';
import { ProposalDraftActions } from './ProposalDraftActions';
import { callerFor, type Caller } from './rules';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

const conflict = apiError(412, 'version_conflict');
/** Conflicts the first time, then answers. */
const once = (then: unknown, first: unknown = conflict) => {
  let n = 0;
  return () => (n++ === 0 ? first : then);
};
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');
const versions = (calls: Call[]) => writes(calls).map((c) => c.headers['if-match']);
const button = (name: string | RegExp, scope = screen.getByRole('dialog')) => within(scope).getByRole('button', { name }) as HTMLButtonElement;
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const input = (label: string) => screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement;

/** After the 412: the alert with Load latest is up and `save` is off; loading turns it on again without sending anything. */
async function loadLatest(save: () => HTMLButtonElement, calls: Call[]) {
  expect(await screen.findByText('This was changed by someone else.')).toBeTruthy();
  await waitFor(() => expect(save().disabled).toBe(true));
  const sent = writes(calls).length;
  await click(screen.getByRole('button', { name: 'Load latest' }));
  await waitFor(() => expect(save().disabled).toBe(false));
  expect(writes(calls)).toHaveLength(sent);
}

const admin: Caller = { userId: 'u1', isSystemAdmin: false, teamRole: 'admin', archived: false, isPurchaser: false, isReceiver: false };

describe('batch writes', () => {
  it.each([
    ['the edit dialog', batch({ status: 'collecting' })],
    ['the proposal draft dialog', batch({ status: 'proposal_draft' })],
  ])('%s keeps the input until Load latest replaces it', async (_, opened) => {
    const latest = { ...opened, title: 'Renamed elsewhere', version: 5 };
    const { calls } = renderWithHub(<EditBatchModal open batch={opened} members={[]} membersLoaded nameOf={(id) => id} onClose={() => undefined} />, {
      'PATCH /batches/b1': once({ ...latest, version: 6 }), 'GET /batches/b1': latest,
    });
    fireEvent.change(await screen.findByLabelText(/^Title/), { target: { value: 'Mine' } });
    await click(button('Save'));
    expect(await screen.findByText('This was changed by someone else.')).toBeTruthy();
    expect(input('Title').value).toBe('Mine');
    await loadLatest(() => button('Save'), calls);
    expect(input('Title').value).toBe('Renamed elsewhere');
    fireEvent.change(input('Title'), { target: { value: 'Mine again' } });
    await click(button('Save'));
    await waitFor(() => expect(versions(calls)).toEqual(['"2"', '"5"']));
  });

  it('the deadline dialog puts the latest deadline back and sends its version', async () => {
    const opened = batch({ status: 'draft', deadline: '2027-01-01T00:00:00Z' });
    const latest = { ...opened, deadline: '2028-01-01T00:00:00Z', version: 5 };
    const { calls } = renderWithHub(<BatchActions batch={opened} caller={admin} pendingItems={1} />, {
      'POST /batches/b1/transitions': once({ ...latest, version: 6 }), 'GET /batches/b1': latest,
    });
    await click(screen.getByRole('button', { name: 'Open for items' }));
    const before = input('Deadline').value;
    await click(button('Open for items'));
    await loadLatest(() => button('Open for items'), calls);
    expect(input('Deadline').value).not.toBe(before);
    await click(button('Open for items'));
    await waitFor(() => expect(versions(calls)).toEqual(['"2"', '"5"']));
  });

  it('a reason dialog keeps the reason', async () => {
    const opened = batch({ status: 'collecting' });
    const { calls } = renderWithHub(<BatchActions batch={opened} caller={admin} pendingItems={0} />, {
      'POST /batches/b1/transitions': once({ ...opened, status: 'cancelled', version: 6 }), 'GET /batches/b1': { ...opened, version: 5 },
    });
    await click(screen.getByRole('button', { name: 'Cancel batch' }));
    fireEvent.change(input('Reason'), { target: { value: 'Too late' } });
    await click(button('Cancel batch'));
    await loadLatest(() => button('Cancel batch'), calls);
    expect(input('Reason').value).toBe('Too late');
    await click(button('Cancel batch'));
    await waitFor(() => expect(versions(calls)).toEqual(['"2"', '"5"']));
  });

  it('closing the dialog releases the lock', async () => {
    const opened = batch({ status: 'collecting' });
    const { calls } = renderWithHub(<BatchActions batch={opened} caller={admin} pendingItems={0} />, {
      'POST /batches/b1/transitions': once({ ...opened, status: 'cancelled', version: 6 }), 'GET /batches/b1': { ...opened, version: 5 },
    });
    await click(screen.getByRole('button', { name: 'Cancel batch' }));
    fireEvent.change(input('Reason'), { target: { value: 'Too late' } });
    await click(button('Cancel batch'));
    await waitFor(() => expect(button('Cancel batch').disabled).toBe(true));
    await click(button('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await click(screen.getByRole('button', { name: 'Cancel batch' }));
    expect(button('Cancel batch').disabled).toBe(false);
    expect(screen.queryByText('This was changed by someone else.')).toBeNull();
    fireEvent.change(input('Reason'), { target: { value: 'Too late' } });
    await click(button('Cancel batch'));
    await waitFor(() => expect(writes(calls)).toHaveLength(2));
  });

  it('the review confirmation', async () => {
    const opened = batch({ status: 'reviewing' });
    const { calls } = renderWithHub(<BatchActions batch={opened} caller={admin} pendingItems={0} undecidedItems={0} items={[]} />, {
      'POST /batches/b1/transitions': once({ ...opened, status: 'purchasing', version: 6 }), 'GET /batches/b1': { ...opened, version: 5 },
    });
    await click(screen.getByRole('button', { name: 'Confirm review' }));
    await click(button('Confirm review'));
    await loadLatest(() => button('Confirm review'), calls);
    await click(button('Confirm review'));
    await waitFor(() => expect(versions(calls)).toEqual(['"2"', '"5"']));
  });

  it.each([
    ['Submit proposal', 'POST /batches/b1/submit_proposal'],
    ['Delete draft', 'DELETE /batches/b1'],
  ])('%s of a proposal draft', async (name, route) => {
    const opened = batch({ status: 'proposal_draft', origin: 'proposed' });
    const { calls } = renderWithHub(<MemoryRouter><ProposalDraftActions batch={opened} itemCount={1} onEdit={() => undefined} /></MemoryRouter>, {
      [route]: once({ ...opened, version: 6 }), 'GET /batches/b1': { ...opened, version: 5 },
    });
    await click(screen.getByRole('button', { name }));
    await click(button(name));
    await loadLatest(() => button(name), calls);
    await click(button(name));
    await waitFor(() => expect(versions(calls)).toEqual(['"2"', '"5"']));
  });
});

const meta = { baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], lookupEnabled: false };
const me = (userId: string, role: 'admin' | 'member') => callerFor({ id: userId, isSystemAdmin: false, isPurchaser: true, isReceiver: false, memberships: [{ teamId: 't1', role }] as never }, 't1');

function showItems(items: ReturnType<typeof item>[], b: ReturnType<typeof batch>, routes: Record<string, unknown>, caller = me('u1', 'admin')) {
  return renderWithHub(<ItemsTab batch={b} team={team()} caller={caller} items={items} nameOf={() => 'Alice'} defaultSubgroupId="g1" />, routes);
}

describe('item writes', () => {
  const collecting = batch({ status: 'collecting' });

  it('the item dialog keeps the input until Load latest replaces it', async () => {
    const opened = item(1, { name: 'Wheel', purpose: 'Drive' });
    const latest = { ...opened, name: 'Wheel 6in', version: 4 };
    const { calls } = renderWithHub(<ItemFormModal open onClose={() => undefined} batch={collecting} team={team()} defaultSubgroupId="g1" item={opened} />, {
      'GET /vendors': { items: [] }, 'GET /meta': meta, 'PUT /items/i1': once({ ...latest, version: 5 }), 'GET /batches/b1/items': { items: [latest] },
    });
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'My wheel' } });
    await click(button('Save'));
    expect(await screen.findByText('This was changed by someone else.')).toBeTruthy();
    expect(input('Name').value).toBe('My wheel');
    await loadLatest(() => button('Save'), calls);
    expect(input('Name').value).toBe('Wheel 6in');
    await click(button('Save'));
    await waitFor(() => expect(versions(calls)).toEqual(['"1"', '"4"']));
  });

  it('a row action dialog', async () => {
    const opened = item(1, { name: 'Wheel' });
    const { calls } = showItems([opened], collecting, {
      'DELETE /items/i1': once({}), 'GET /batches/b1/items': { items: [{ ...opened, version: 4 }] },
    });
    await openRowMenu(rowWith('Wheel'));
    await chooseMenuItem('Delete');
    await click(button('Delete'));
    await loadLatest(() => button('Delete'), calls);
    await click(button('Delete'));
    await waitFor(() => expect(versions(calls)).toEqual(['"1"', '"4"']));
  });

  it('the resubmit dialog keeps the reply', async () => {
    const returned = item(1, { name: 'Wheel', status: 'returned', version: 2, review: { decision: 'returned', by: 'u2', at: '2026-01-01T00:00:00Z', comment: 'Why?', forced: false, atVersion: 2 } });
    const { calls } = showItems([returned], batch({ status: 'reviewing' }), {
      'POST /items/i1/resubmit': once({ ...returned, status: 'pending', version: 5 }), 'GET /batches/b1/items': { items: [{ ...returned, version: 4 }] },
    });
    await openRowMenu(rowWith('Wheel'));
    await chooseMenuItem('Resubmit');
    fireEvent.change(input('Reply to the approver'), { target: { value: 'For the arm' } });
    await click(button('Resubmit'));
    await loadLatest(() => button('Resubmit'), calls);
    expect(input('Reply to the approver').value).toBe('For the arm');
    await click(button('Resubmit'));
    await waitFor(() => expect(versions(calls)).toEqual(['"2"', '"4"']));
  });

  it('an inline quantity: the row cannot be edited until Load latest, then sends the new version', async () => {
    const opened = item(1, { name: 'Wheel', quantity: 5 });
    const { calls, rerender } = showItems([opened], collecting, {
      'PUT /items/i1': once({ ...opened, quantity: 7, version: 5 }), 'GET /batches/b1/items': { items: [{ ...opened, version: 4 }] },
    });
    const part = <E extends HTMLElement>(p: string) => rowWith('Wheel').querySelector<E>(`[data-scope="editable"][data-part="${p}"]`);
    const type = async (value: string) => {
      await act(async () => { part('preview')!.blur(); part('preview')!.focus(); });
      await act(async () => { fireEvent.change(part('input')!, { target: { value } }); });
      await act(async () => { fireEvent.blur(part('input')!); });
    };
    await type('7');
    expect(await screen.findByText('#1 Wheel: the quantity 7 was not saved.')).toBeTruthy();
    expect(part('preview')).toBeNull();
    await click(screen.getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(writes(calls)).toHaveLength(1);
    // The page hands over the refetched items.
    rerender(<ItemsTab batch={collecting} team={team()} caller={me('u1', 'admin')} items={[{ ...opened, version: 4 }]} nameOf={() => 'Alice'} defaultSubgroupId="g1" />);
    await type('7');
    await waitFor(() => expect(versions(calls)).toEqual(['"1"', '"4"']));
  });

  it('match vendors', async () => {
    const items = [item(1, { status: 'approved', vendorName: 'Zed' })];
    const { calls, rerender } = showItems(items, batch({ status: 'purchasing' }), {
      'POST /batches/b1/match-vendors': once({ batch: batch({ version: 6 }), linked: [], unmatchedCount: 1 }),
      'GET /batches/b1': batch({ status: 'purchasing', version: 5 }), 'GET /batches/b1/items': { items },
    });
    const match = () => screen.getByRole('button', { name: 'Match vendors' }) as HTMLButtonElement;
    await click(match());
    await loadLatest(match, calls);
    // The page hands over the refetched batch.
    rerender(<ItemsTab batch={batch({ status: 'purchasing', version: 5 })} team={team()} caller={me('u1', 'admin')} items={items} nameOf={() => 'Alice'} defaultSubgroupId="g1" />);
    await click(match());
    await waitFor(() => expect(versions(calls)).toEqual(['"2"', '"5"']));
  });
});

describe('review', () => {
  const reviewing = batch({ status: 'reviewing' });
  const items = [item(1, { name: 'Servo' }), item(2, { name: 'Cable' })];
  const latest = [{ ...items[0]!, version: 4 }, { ...items[1]!, version: 2 }];
  const stale = apiError(412, 'version_conflict', { items: [{ itemId: 'i1', stale: true }] });
  const routes = () => ({ 'POST /batches/b1/reviews': once({ batch: reviewing }, stale), 'GET /batches/b1/items': { items: latest } });
  const selectBoth = async () => {
    for (const box of screen.getAllByRole('checkbox', { name: 'Select row' })) await click(box);
  };

  it('Load latest keeps the stale items listed, sends nothing by itself, and the dialog then sends the new versions', async () => {
    const { calls } = showItems(items, reviewing, routes());
    await selectBoth();
    await click(screen.getByRole('button', { name: 'Return' }));
    fireEvent.change(input('Comment'), { target: { value: 'Which?' } });
    await click(button('Return'));
    expect(await screen.findByText('#1 Servo', { selector: 'li' })).toBeTruthy();
    await loadLatest(() => button('Return'), calls);
    expect(screen.getByText('#1 Servo', { selector: 'li' })).toBeTruthy();
    expect(input('Comment').value).toBe('Which?');
    await click(button('Return'));
    await waitFor(() => expect(writes(calls)).toHaveLength(2));
    expect(writes(calls)[1]!.body).toEqual({ decisions: [{ itemId: 'i1', decision: 'return', version: 4, comment: 'Which?' }, { itemId: 'i2', decision: 'return', version: 2, comment: 'Which?' }] });
  });

  it('a failed approval offers Load latest beside the buttons, which stay off until then', async () => {
    const { calls } = showItems(items, reviewing, routes());
    await selectBoth();
    const approve = () => screen.getByRole('button', { name: 'Approve selected' }) as HTMLButtonElement;
    await click(approve());
    await loadLatest(approve, calls);
    expect(screen.getByText('#1 Servo', { selector: 'li' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load latest' })).toBeNull();
  });
});
