import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TeamContext } from '../features/teams/TeamContext';
import i18n from '../i18n';
import { routes } from '../router';
import { apiError, batch, me, meAnswer, noAccessAnswer, renderWithHub, team, type Routes } from '../test/fakeApi';
import { HomePage } from './HomePage';
import { TeamOverview } from './TeamOverview';

vi.mock('../config', () => ({ useRuntimeConfig: () => ({}), withBase: (p: string) => p }));
vi.mock('../auth/AuthGate', () => ({
  useSession: () => ({ user: { profile: { name: 'Alice Example' } }, logout: vi.fn() }),
}));

beforeAll(() => i18n.changeLanguage('en'));

// The admin and home pages are fetched when first shown, which can take longer than the default wait.
const slow = { timeout: 5000 };

const base: Routes = {
  'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false, emailEnabled: false },
  'GET /reference-rates': { items: [], nextCursor: null },
  'GET /admin/role-mappings': { items: [], nextCursor: null },
  'GET /me/tasks': {},
  'GET /categories': { items: [] },
  'GET /teams': { items: [{ id: 't1', slug: 'robotics', name: 'Robotics', description: 'Robot team', archived: false }], nextCursor: null },
};

function open(path: string, extra: Routes) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, ...renderWithHub(<RouterProvider router={router} />, { ...base, ...extra }) };
}
const tabs = () => screen.queryAllByRole('tab').map((t) => t.textContent);

describe('the admin section by role', () => {
  it('gives a system admin the rates and role mappings', async () => {
    const { router } = open('/admin', { 'GET /me': me({ isSystemAdmin: true }) });
    expect(await screen.findByRole('heading', { name: 'Admin' }, slow)).toBeTruthy();
    expect(tabs()).toEqual(['Reference rates', 'Role mappings']);
    expect(router.state.location.pathname).toBe('/admin/reference-rates');
  });

  it.each([
    ['a purchaser', { isPurchaser: true }],
    ['a member', {}],
  ])('refuses %s at the role mappings without asking for them', async (_who, roles) => {
    const { calls } = open('/admin/role-mappings', { 'GET /me': me(roles) });
    expect(await screen.findByText('Your roles do not open this page.', {}, slow)).toBeTruthy();
    expect(calls.some((c) => c.path === '/admin/role-mappings')).toBe(false);
  });

  it.each([['a purchaser', { isPurchaser: true }], ['a member', {}]])('lets %s read the rates, alone', async (_who, roles) => {
    open('/admin/reference-rates', { 'GET /me': me(roles) });
    expect(await screen.findByRole('heading', { name: 'Reference rates' }, slow)).toBeTruthy();
    expect(tabs()).toEqual([]);
  });
});

describe('the Purchasing section by role', { timeout: 20_000 }, () => {
  const lists: Routes = {
    'GET /batches': { items: [], nextCursor: null }, 'GET /vendor-orders': { items: [], nextCursor: null },
    'GET /deliveries': { items: [], nextCursor: null }, 'GET /delivery-lines': { items: [], nextCursor: null },
    'GET /purchase-queue': { items: [], nextCursor: null }, 'GET /problems': { items: [], nextCursor: null },
  };
  const at = (path: string, roles: Parameters<typeof me>[0]) => open(path, { ...lists, 'GET /me': me(roles) });
  const heading = () => screen.findByRole('heading', { name: 'Purchasing', level: 1 }, slow);
  const selected = () => screen.queryAllByRole('tab', { selected: true }).map((t) => t.textContent);

  it.each([
    ['a member', {}, ['Batches', 'Vendor orders']],
    ['a receiver', { isReceiver: true }, ['Batches', 'Vendor orders', 'Receiving']],
    ['a system admin', { isSystemAdmin: true }, ['Batches', 'Vendor orders', 'Receiving']],
    ['a purchaser', { isPurchaser: true }, ['Batches', 'To purchase', 'Vendor orders', 'Receiving']],
  ])('gives %s these tabs', async (_who, roles, expected) => {
    at('/batches', roles);
    await heading();
    expect(tabs()).toEqual(expected);
    expect(selected()).toEqual(['Batches']);
  });

  it('keeps Receiving open on the deliveries, with registering a box on both', async () => {
    // Loaded beforehand: the two pages of the tab are fetched when first shown.
    await Promise.all([import('./ReceivingPage'), import('./DeliveriesPage')]);
    const { router } = at('/receiving', { isReceiver: true });
    await heading();
    // By text: role queries take seconds on a page this large once the earlier tests' styles have piled up.
    const link = async (text: string) => (await screen.findByText(text, {}, slow)).closest('a')!;
    expect((await link('Register a box')).getAttribute('href')).toBe('/deliveries/new');
    await act(async () => void fireEvent.click(await link('All deliveries')));
    expect((await link('Back to receiving')).getAttribute('href')).toBe('/receiving');
    expect(router.state.location.pathname).toBe('/deliveries');
    expect(selected()).toEqual(['Receiving']);
    expect((await link('Register a box')).getAttribute('href')).toBe('/deliveries/new');
  });

  it.each(['/receiving', '/deliveries', '/purchasing'])('refuses a member at %s, with every tab still to choose', async (path) => {
    const { calls } = at(path, {});
    await heading();
    expect(await screen.findByRole('heading', { name: 'No access' }, slow)).toBeTruthy();
    expect(selected()).toEqual([]);
    expect(calls.some((c) => ['/deliveries', '/delivery-lines', '/purchase-queue'].includes(c.path))).toBe(false);
  });

  it.each([['a purchaser', { isPurchaser: true }, true], ['a member', {}, false]])('links %s from the vendor orders to the rates: %#', async (_who, roles, linked) => {
    at('/vendor-orders', roles);
    await heading();
    await screen.findByText('No vendor orders yet', {}, slow);
    expect(screen.queryByRole('link', { name: 'Reference rates' })?.getAttribute('href') ?? null).toBe(linked ? '/admin/reference-rates' : null);
  });
});

describe('the home page', () => {
  const home = (routesOver: Routes = {}) =>
    renderWithHub(<MemoryRouter><HomePage /></MemoryRouter>, { ...base, 'GET /me': me(), 'partbook GET /me': meAnswer(), ...routesOver });

  it('lists the teams with the own role, without team creation', async () => {
    home();
    expect(await screen.findByRole('link', { name: 'Robotics' })).toBeTruthy();
    expect(await screen.findByText('Admin')).toBeTruthy();
    expect(screen.getByText("You're all caught up")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create team' })).toBeNull();
  });

  it('offers system admins to create a team, and says when there is none', async () => {
    home({ 'GET /me': me({ isSystemAdmin: true }), 'GET /teams': { items: [], nextCursor: null } });
    expect(await screen.findByRole('button', { name: 'Create team' })).toBeTruthy();
    expect(await screen.findByText('There are no teams yet')).toBeTruthy();
  });

  it('shows a failed team list as an error', async () => {
    home({ 'GET /teams': apiError(503, 'upstream_unavailable') });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('There are no teams yet')).toBeNull();
  });

  const id = (n: number) => String(n).padStart(24, '0');
  const category = (n: number, name: string, parent?: number) =>
    ({ id: id(n), name, parentId: parent === undefined ? null : id(parent), ancestorIds: parent === undefined ? [] : [id(parent)] });
  const categories = (count: number) => ({ items: Array.from({ length: count }, (_, i) => category(i + 1, `Group ${String(i + 1).padStart(2, '0')}`)) });
  const section = () => screen.findByRole('navigation', { name: 'Part categories' });
  const names = (nav: HTMLElement) => within(nav).getAllByRole('link').map((a) => a.textContent);

  it('links the top-level categories to the part list, then all parts', async () => {
    home({ 'GET /categories': { items: [category(2, 'Tools'), category(1, 'Hardware'), category(3, 'Screws', 1)] } });
    const nav = await section();
    expect(names(nav)).toEqual(['Hardware', 'Tools', 'All parts']);
    expect(within(nav).getByRole('link', { name: 'Hardware' }).getAttribute('href')).toBe(`/parts?categoryId=${id(1)}`);
    expect(within(nav).getByRole('link', { name: 'All parts' }).getAttribute('href')).toBe('/parts');
    expect(within(nav).queryByRole('button')).toBeNull();
  });

  it('hides the categories while the search has text', async () => {
    const none = { items: [], nextCursor: null };
    const { calls, qc } = renderWithHub(<MemoryRouter initialEntries={['/?q=bolt']}><HomePage /></MemoryRouter>, {
      ...base, 'GET /me': me(), 'partbook GET /me': meAnswer(), 'GET /parts': none, 'GET /companies': none, 'GET /batches': none, 'GET /vendor-orders': none,
    });
    // The catalog grants the user: its lists are searched, the categories are not asked for.
    await waitFor(() => expect(calls.some((c) => c.path === '/parts')).toBe(true));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByRole('navigation', { name: 'Part categories' })).toBeNull();
    expect(calls.some((c) => c.path === '/categories')).toBe(false);
  });

  it('shows no categories and asks for no list when the catalog denies the user', async () => {
    const { calls, qc } = home({ 'partbook GET /me': noAccessAnswer(), 'GET /categories': categories(2) });
    expect(await screen.findByRole('link', { name: 'Robotics' })).toBeTruthy();
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByRole('navigation', { name: 'Part categories' })).toBeNull();
    expect(calls.some((c) => c.service === 'partbook' && c.path !== '/me')).toBe(false);
  });

  it('shows all of nine categories', async () => {
    home({ 'GET /categories': categories(9) });
    const nav = await section();
    expect(names(nav)).toHaveLength(10);
    expect(within(nav).queryByRole('button')).toBeNull();
  });

  it('shows the first eight of more categories, and the rest on request', async () => {
    home({ 'GET /categories': categories(10) });
    const nav = await section();
    expect(names(nav)).toHaveLength(9);
    expect(within(nav).queryByRole('link', { name: 'Group 09' })).toBeNull();
    const more = within(nav).getByRole('button', { name: 'Show more' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await act(async () => void fireEvent.click(more));
    expect(names(nav)).toHaveLength(11);
    const less = within(nav).getByRole('button', { name: 'Show less' });
    expect(less.getAttribute('aria-expanded')).toBe('true');
    await act(async () => void fireEvent.click(less));
    expect(names(nav)).toHaveLength(9);
  });

  it('keeps the rest of the page when the categories fail, and offers a retry', async () => {
    let up = false;
    home({ 'GET /categories': () => (up ? categories(1) : apiError(503, 'upstream_unavailable')) });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(await screen.findByRole('link', { name: 'Robotics' })).toBeTruthy();
    up = true;
    await act(async () => void fireEvent.click(retry));
    expect(await screen.findByRole('link', { name: 'Group 01' })).toBeTruthy();
  });

  it('at / shows a failed /me with a retry, then the home page', async () => {
    let up = false;
    const { router } = open('/', { 'GET /me': () => (up ? me() : apiError(503, 'upstream_unavailable')) });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(router.state.location.pathname).toBe('/');
    up = true;
    await act(async () => void fireEvent.click(retry));
    expect(await screen.findByRole('link', { name: 'Robotics' }, slow)).toBeTruthy();
  });
});

describe("a team's batches", () => {
  const b = (n: number) => batch({ id: `b${n}`, number: n, title: `Order ${n}` });

  it('are paged with previous and next, not appended', async () => {
    const ctx = { teamId: 't1', slug: 'robotics', team: team(), full: team(), canAdmin: false, isMember: true };
    renderWithHub(<MemoryRouter><TeamContext.Provider value={ctx}><TeamOverview /></TeamContext.Provider></MemoryRouter>, {
      'GET /me': me(),
      'GET /batches': (_body: unknown, url: URL) =>
        url.searchParams.get('cursor') === 'c2' ? { items: [b(2)], nextCursor: null } : { items: [b(1)], nextCursor: 'c2' },
    });
    expect(await screen.findByRole('link', { name: 'Order 1' })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Next page' })));
    expect(await screen.findByRole('link', { name: 'Order 2' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Order 1' })).toBeNull();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Previous page' })));
    expect(await screen.findByRole('link', { name: 'Order 1' })).toBeTruthy();
  });
});
