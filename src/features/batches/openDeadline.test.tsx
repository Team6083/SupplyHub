import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { apiError, batch, renderWithHub } from '../../test/fakeApi';
import type { Batch } from '../../api/procurementHub/types';
import { BatchActions } from './BatchActions';
import { toLocalInput } from './datetime';
import type { Caller } from './rules';

beforeAll(() => void i18n.changeLanguage('en'));

const admin: Caller = { userId: 'u1', isSystemAdmin: false, teamRole: 'admin', archived: false, isPurchaser: false, isReceiver: false };
const future = '2099-03-01T16:30:00Z';
const later = '2099-04-02T10:00';
const past = '2020-01-01T00:00:00Z';
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });

async function openDialog(b: Batch, routes: Record<string, unknown>) {
  const api = renderWithHub(<BatchActions batch={b} caller={admin} pendingItems={0} />, { 'GET /reference-rates': { items: [] }, ...routes });
  await click(screen.getByRole('button', { name: 'Open for items' }));
  const dialog = await screen.findByRole('dialog');
  const input = within(dialog).getByLabelText(/^Deadline/) as HTMLInputElement;
  const submit = () => click(within(dialog).getByRole('button', { name: 'Open for items' }));
  const writes = () => api.calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.path, c.headers['if-match'], c.body]);
  return { dialog, input, submit, writes };
}

describe('open for items', () => {
  const draft = batch({ status: 'draft', deadline: future });

  it('saves a changed deadline first, then opens with the new version', async () => {
    const d = await openDialog(draft, {
      'PATCH /batches/b1': batch({ status: 'draft', version: 3 }),
      'POST /batches/b1/transitions': batch({ status: 'collecting', version: 4 }),
    });
    fireEvent.change(d.input, { target: { value: later } });
    await d.submit();
    await waitFor(() => expect(d.writes()).toHaveLength(2));
    const deadline = new Date(later).toISOString();
    expect(d.writes()).toEqual([
      ['PATCH', '/batches/b1', '"2"', { deadline }],
      ['POST', '/batches/b1/transitions', '"3"', { action: 'open', deadline }],
    ]);
  });

  it('does not patch an unchanged deadline', async () => {
    const d = await openDialog(draft, { 'POST /batches/b1/transitions': batch({ status: 'collecting', version: 3 }) });
    await d.submit();
    await waitFor(() => expect(d.writes()).toHaveLength(1));
    expect(d.writes()[0]![0]).toBe('POST');
  });

  it('shows the error of a failed opening after the deadline was saved, and retries', async () => {
    let tries = 0;
    const deadline = new Date(later).toISOString();
    const d = await openDialog(draft, {
      'PATCH /batches/b1': batch({ status: 'draft', deadline, version: 3 }),
      'POST /batches/b1/transitions': () => (++tries === 1 ? apiError(500, 'internal_error') : batch({ status: 'collecting', version: 4 })),
    });
    fireEvent.change(d.input, { target: { value: later } });
    await d.submit();
    await within(d.dialog).findByRole('alert');
    expect(d.input.value).toBe(toLocalInput(deadline));
    await d.submit();
    await waitFor(() => expect(tries).toBe(2));
    expect(d.writes().map((w) => [w[0], w[2]])).toEqual([['PATCH', '"2"'], ['POST', '"3"'], ['POST', '"3"']]);
  });

  it('asks for a new deadline when the stored one has passed', async () => {
    const d = await openDialog(batch({ status: 'draft', deadline: past }), {
      'PATCH /batches/b1': batch({ status: 'draft', version: 3 }),
      'POST /batches/b1/transitions': batch({ status: 'collecting', version: 4 }),
    });
    expect(d.input.value).toBe('');
    expect(d.input.required).toBe(true);
    await d.submit();
    expect(d.writes()).toHaveLength(0);
    fireEvent.change(d.input, { target: { value: later } });
    await d.submit();
    await waitFor(() => expect(d.writes().map((w) => w[0])).toEqual(['PATCH', 'POST']));
  });
});
