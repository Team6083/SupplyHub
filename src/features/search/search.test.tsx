import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { routes } from '../../router';
import { apiError, batch, me, meAnswer, noAccessAnswer, renderWithApi, renderWithHub, type Routes } from '../../test/fakeApi';

vi.mock('../../config', () => ({ useRuntimeConfig: () => ({}), withBase: (p: string) => p }));
vi.mock('../../auth/AuthGate', () => ({
  useSession: () => ({ user: { profile: { name: 'Alice Example' } }, logout: vi.fn() }),
}));

beforeAll(() => i18n.changeLanguage('en'));

// The home page is fetched when first shown.
const slow = { timeout: 5000 };

const page = (...items: object[]) => ({ items, nextCursor: null });
const base: Routes = {
  'partbook GET /me': meAnswer(),
  'procurementHub GET /me': me(),
  'GET /me/tasks': {},
  'GET /teams': page(),
  'GET /categories': page(),
  'GET /parts': page({ id: 'p1', name: 'M3 bolt', description: 'Steel', status: 'active', manufacturerParts: [] }),
  'GET /companies': page({ id: 'c1', name: 'Bolt Works', aliases: [], isSupplier: true, isManufacturer: false }),
  'GET /batches': page(batch({ title: 'Bolt order' })),
  'GET /vendor-orders': page({ id: 'o1', number: 12, vendorName: 'Bolt Works', externalOrderNo: 'X-1', status: 'placed' }),
  'GET /deliveries': page({ id: 'd1', number: 4, source: 'Courier', receivedAt: '2026-01-02', voided: null }),
};

function open(path: string, over: Routes = {}, render = renderWithHub) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, ...render(<RouterProvider router={router} />, { ...base, ...over }) };
}

const link = (name: string) => screen.findByRole('link', { name }, slow);
const box = () => screen.findByRole('searchbox', { name: 'Search everything' }, slow);
const ctrlK = (target: Element = document.body) => act(async () => void fireEvent.keyDown(target, { key: 'k', ctrlKey: true }));

describe('the search on the home page', { timeout: 20_000 }, () => {
  it('shows the matches of every list, in place of the tasks and teams', async () => {
    open('/?q=bolt', { 'procurementHub GET /me': me({ isReceiver: true }) });
    for (const name of ['M3 bolt', 'Bolt Works', '#7 Bolt order', 'VO-12', 'DL-4']) expect(await link(name)).toBeTruthy();
    expect(screen.queryByText("You're all caught up")).toBeNull();
  });

  it('lists the variants that match themselves, not their template part in their place', async () => {
    const { calls } = open('/?q=bolt');
    expect(await link('M3 bolt')).toBeTruthy();
    const { query } = calls.find((c) => c.path === '/parts')!;
    expect(query.get('q')).toBe('bolt');
    expect(query.has('groupVariants')).toBe(false);
  });

  it('asks the catalog for no list when it denies the user', async () => {
    const { calls } = open('/?q=bolt', { 'partbook GET /me': noAccessAnswer() });
    expect(await link('#7 Bolt order')).toBeTruthy();
    expect(calls.some((c) => ['/parts', '/companies'].includes(c.path))).toBe(false);
  });

  it('asks for no deliveries for a plain member', async () => {
    const { calls } = open('/?q=bolt');
    expect(await link('VO-12')).toBeTruthy();
    expect(calls.some((c) => c.path === '/deliveries')).toBe(false);
  });

  it('keeps the other matches when one list fails', async () => {
    open('/?q=bolt', { 'GET /batches': apiError(503, 'upstream_unavailable') });
    expect(await screen.findByRole('alert', {}, slow)).toBeTruthy();
    expect(await link('M3 bolt')).toBeTruthy();
    expect(await link('VO-12')).toBeTruthy();
  });

  it('focuses the box with /, and leaves / alone while typing', async () => {
    open('/');
    const input = await box();
    await act(async () => void fireEvent.keyDown(document.body, { key: '/' }));
    expect(document.activeElement).toBe(input);
    expect(fireEvent.keyDown(input, { key: '/' })).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the search elsewhere', { timeout: 20_000 }, () => {
  it('opens a dialog from the header, asking nothing of purchasing where there is none', async () => {
    const { calls, router } = open('/nowhere', {}, renderWithApi);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Search' })));
    const dialog = await screen.findByRole('dialog', { name: 'Search' });
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'bolt' } });
    const part = await link('M3 bolt');
    expect(calls.some((c) => c.service === 'procurementHub')).toBe(false);
    await act(async () => void fireEvent.click(part));
    expect(router.state.location.pathname).toBe('/parts/p1');
    // jsdom never ends the closing animation, so the closed dialog stays in the DOM.
    await waitFor(() => expect(dialog.getAttribute('data-state')).toBe('closed'));
  });

  it('opens with Ctrl+K, but not from / in an input or over another dialog', async () => {
    open('/nowhere');
    const input = document.body.appendChild(document.createElement('input'));
    await act(async () => void fireEvent.keyDown(input, { key: '/' }));
    input.remove();
    const other = document.body.appendChild(document.createElement('div'));
    other.setAttribute('role', 'dialog');
    await ctrlK();
    other.remove();
    expect(screen.queryByRole('dialog')).toBeNull();
    await ctrlK();
    expect(await screen.findByRole('dialog', { name: 'Search' })).toBeTruthy();
  });
});
