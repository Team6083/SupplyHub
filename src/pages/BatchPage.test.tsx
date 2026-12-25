import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, batch, me, member, renderWithHub, team } from '../test/fakeApi';
import { BatchPage } from './BatchPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

describe('BatchPage', () => {
  it('keeps the page and the open dialog when a refetch of the batch fails', async () => {
    let gets = 0;
    const { qc } = renderWithHub(
      <MemoryRouter initialEntries={['/batches/b1']}><Routes><Route path="/batches/:id" element={<BatchPage />} /></Routes></MemoryRouter>,
      {
        'GET /me': me(), 'GET /teams/t1': team(), 'GET /batches/b1/items': { items: [] },
        'GET /batches/b1': () => (++gets === 1 ? batch({ status: 'collecting' }) : apiError(500, 'internal_error')),
      },
    );
    await act(async () => { fireEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]!); });
    const dialog = await screen.findByRole('dialog');
    const title = within(dialog).getByLabelText(/^Title/) as HTMLInputElement;
    fireEvent.change(title, { target: { value: 'Mine' } });
    await act(async () => { await qc.invalidateQueries(); });
    expect(gets).toBeGreaterThan(1);
    expect(await screen.findByRole('alert', { hidden: true })).toBeTruthy();
    expect(title.isConnected).toBe(true);
    expect(title.value).toBe('Mine');
    expect(screen.getByText('#7 Spring order')).toBeTruthy();
  });

  const show = (routes: Record<string, unknown>) => renderWithHub(
    <MemoryRouter initialEntries={['/batches/b1']}><Routes><Route path="/batches/:id" element={<BatchPage />} /></Routes></MemoryRouter>,
    { 'GET /me': me(), 'GET /teams/t1': team(), 'GET /batches/b1/items': { items: [] }, ...routes },
  );
  const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });

  it('keeps the conflict lock of an open action dialog when the closed edit dialog goes away', async () => {
    let current = batch({ status: 'collecting' });
    show({
      'GET /batches/b1': () => current,
      // Someone else cancelled it: there is nothing left to edit.
      'POST /batches/b1/transitions': () => { current = batch({ status: 'cancelled', statusBeforeCancel: 'collecting', version: 9 }); return apiError(412, 'version_conflict'); },
    });
    await click((await screen.findAllByRole('button', { name: 'Close collection' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    const confirm = () => within(dialog).getByRole('button', { name: 'Close collection' }) as HTMLButtonElement;
    await click(confirm());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit', hidden: true })).toBeNull());
    await within(dialog).findByRole('button', { name: 'Load latest' });
    expect(confirm().disabled).toBe(true);
  });

  it('lists assigned people who are no longer eligible, so they can be unticked', async () => {
    const { calls } = show({
      'GET /batches/b1': batch({ status: 'collecting', assignments: { approvers: ['u1', 'gone'], purchasers: ['p1'] } }),
      'GET /teams/t1/members': { items: [member('u1', 'Alice'), member('p1', 'Pat')] },
      'GET /users': { items: [] },
      'PUT /batches/b1/assignments': batch({ version: 3 }),
    });
    await click((await screen.findAllByRole('button', { name: 'Edit' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await click(await within(dialog).findByRole('checkbox', { name: 'Former member (no longer eligible)' }));
    await click(within(dialog).getByRole('checkbox', { name: 'Pat (no longer eligible)' }));
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ approvers: ['u1'], purchasers: [] }));
  });
});
