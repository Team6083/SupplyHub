import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { renderWithHub } from '../test/fakeApi';
import { DeliveriesPage } from './DeliveriesPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

const summary = (number: number) => ({
  id: `d${number}`, number, receivedAt: '2026-01-01', source: 'WCP', note: '', lineCount: 1, pendingLineCount: 0, voided: null, createdAt: '2026-01-01T00:00:00Z',
});

describe('DeliveriesPage', () => {
  it('pages by cursor, with the filters and the page in the URL', async () => {
    const router = createMemoryRouter([{ path: '/deliveries', element: <DeliveriesPage /> }], { initialEntries: ['/deliveries?from=2026-01-01'] });
    const { calls } = renderWithHub(<RouterProvider router={router} />, {
      'GET /deliveries': (_b: unknown, url: URL) =>
        url.searchParams.get('cursor') ? { items: [summary(1)], nextCursor: null } : { items: [summary(2)], nextCursor: 'c2' },
    });
    expect(await screen.findByRole('link', { name: 'DL-2' })).toBeTruthy();
    expect(calls[0]?.query.get('from')).toBe('2026-01-01');
    expect(calls[0]?.query.get('voided')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByRole('link', { name: 'DL-1' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'DL-2' })).toBeNull();
    expect(router.state.location.search).toBe('?from=2026-01-01&cursor=c2');

    fireEvent.change(screen.getByPlaceholderText('Search DL number, source or note'), { target: { value: 'WCP' } });
    await waitFor(() => expect(router.state.location.search).toBe('?from=2026-01-01&q=WCP'));
  });
});
