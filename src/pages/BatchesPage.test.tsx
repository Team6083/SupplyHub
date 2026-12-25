import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { batch, me, renderWithHub, team } from '../test/fakeApi';
import { BatchesPage } from './BatchesPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

function Where() {
  return <output data-testid="url">{useLocation().search}</output>;
}
const url = () => screen.getByTestId('url').textContent;

const show = (at: string) => renderWithHub(<MemoryRouter initialEntries={[at]}><BatchesPage /><Where /></MemoryRouter>, {
  'GET /me': me(), 'GET /teams': { items: [team()] },
  'GET /batches': (_: unknown, u: URL) => (u.searchParams.get('cursor')
    ? { items: [batch({ id: 'b2', title: 'Older order' })], nextCursor: null }
    : { items: [batch({ title: 'Spring order' })], nextCursor: 'c2' }),
});
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

describe('BatchesPage', () => {
  it('pages by cursor in the URL, one page at a time, keeping the filters', async () => {
    const { calls } = show('/batches?team=t1&q=order');
    expect(await screen.findByText('Spring order')).toBeTruthy();
    await click('Next page');
    expect(await screen.findByText('Older order')).toBeTruthy();
    expect(screen.queryByText('Spring order')).toBeNull();
    expect(url()).toBe('?team=t1&q=order&cursor=c2');
    const last = calls.filter((c) => c.path === '/batches').at(-1)!;
    expect(Object.fromEntries(last.query)).toEqual({ teamId: 't1', q: 'order', cursor: 'c2', limit: '25' });
    await click('Previous page');
    await waitFor(() => expect(url()).toBe('?team=t1&q=order'));
  });

  it('starts at the first page when a filter changes', async () => {
    show('/batches?cursor=c2');
    expect(await screen.findByText('Older order')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'spring' } });
    await waitFor(() => expect(url()).toBe('?q=spring'));
  });
});
