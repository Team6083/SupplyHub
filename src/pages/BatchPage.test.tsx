import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, batch, me, renderWithHub, team } from '../test/fakeApi';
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
});
