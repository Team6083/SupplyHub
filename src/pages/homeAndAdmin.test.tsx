import { act, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TeamContext } from '../features/teams/TeamContext';
import i18n from '../i18n';
import { routes } from '../router';
import { apiError, batch, me, renderWithHub, team, type Routes } from '../test/fakeApi';
import { HomePage } from './HomePage';
import { TeamOverview } from './TeamOverview';

vi.mock('../config', () => ({ useRuntimeConfig: () => ({}), withBase: (p: string) => p }));
vi.mock('../auth/AuthGate', () => ({
  useSession: () => ({ user: { profile: { name: 'Alice Example' } }, logout: vi.fn() }),
}));

beforeAll(() => i18n.changeLanguage('en'));

// The admin and home pages are fetched when first shown, which can take longer than the default wait.
const slow = { timeout: 5000 };

const vendor = {
  id: 'v1', name: 'Acme', aliases: [], defaultCurrency: 'TWD', website: '', notes: '', active: true, partbookCompanyId: 'c1', version: 1,
};
const base: Routes = {
  'GET /meta': { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false, emailEnabled: false },
  'GET /vendors': { items: [vendor], nextCursor: null },
  'GET /reference-rates': { items: [], nextCursor: null },
  'GET /admin/role-mappings': { items: [], nextCursor: null },
  'GET /me/tasks': {},
  'GET /teams': { items: [{ id: 't1', slug: 'robotics', name: 'Robotics', description: 'Robot team', archived: false }], nextCursor: null },
};

function open(path: string, extra: Routes) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, ...renderWithHub(<RouterProvider router={router} />, { ...base, ...extra }) };
}
const tabs = () => screen.queryAllByRole('tab').map((t) => t.textContent);

describe('the admin section by role', () => {
  it('gives a purchaser the vendors and rates, with linked vendors leading to their company', async () => {
    open('/admin/vendors', { 'GET /me': me({ isPurchaser: true }) });
    const link = await screen.findByRole('link', { name: 'Acme' }, slow);
    expect(link.getAttribute('href')).toBe('/companies/c1');
    expect(tabs()).toEqual(['Vendors', 'Reference rates']);
  });

  it('gives a system admin every tab', async () => {
    open('/admin/vendors', { 'GET /me': me({ isSystemAdmin: true }) });
    expect(await screen.findByRole('link', { name: 'Acme' }, slow)).toBeTruthy();
    expect(tabs()).toEqual(['Vendors', 'Reference rates', 'Role mappings']);
  });

  it.each([
    ['a purchaser', '/admin/role-mappings', { isPurchaser: true }],
    ['a member', '/admin/vendors', {}],
  ])('refuses %s at %s without asking for its data', async (_who, path, roles) => {
    const { calls } = open(path, { 'GET /me': me(roles) });
    expect(await screen.findByText('Your roles do not open this page.', {}, slow)).toBeTruthy();
    expect(calls.some((c) => c.path === '/vendors' || c.path === '/admin/role-mappings')).toBe(false);
  });

  it('lets anyone with purchasing read the rates, alone', async () => {
    open('/admin/reference-rates', { 'GET /me': me() });
    expect(await screen.findByRole('heading', { name: 'Reference rates' }, slow)).toBeTruthy();
    expect(tabs()).toEqual([]);
  });

  it('leads the old vendors address to the one vendor screen', async () => {
    const { router } = open('/purchasing/vendors', { 'GET /me': me({ isPurchaser: true }) });
    expect(await screen.findByRole('link', { name: 'Acme' }, slow)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/admin/vendors');
  });
});

describe('the home page', () => {
  const home = (routesOver: Routes = {}) =>
    renderWithHub(<MemoryRouter><HomePage /></MemoryRouter>, { ...base, 'GET /me': me(), ...routesOver });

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
