import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider, createMemoryRouter, useLocation, useParams } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RouteAnchor } from './components/RouteLinks';
import { Provider } from './components/ui/provider';
import i18n from './i18n';
import { createAppRouter, routes, toBasename } from './router';

// Pages and chrome need auth and API context; stand-ins show which route matched and with which params.
function stub(name: string) {
  return function Stub() {
    const params = useParams();
    const { pathname } = useLocation();
    return <p data-testid="page">{`${name} ${JSON.stringify(params)} ${pathname}`}</p>;
  };
}
vi.mock('./components/AppFrame', () => ({ AppFrame: ({ children }: { children: ReactNode }) => children }));
// The purchasing pages: their gate and roles let everyone through here; `/` follows what the test says about access.
const access = vi.hoisted(() => ({ status: 'denied', partbook: 'granted' }));
vi.mock('./auth/useAccess', () => ({
  useBackendAccess: (service: string) => (service === 'partbook' ? { status: access.partbook } : { status: access.status, error: new Error('boom'), retry: () => {} }),
}));
vi.mock('./auth/PurchasingGate', async () => {
  const { Outlet } = await import('react-router');
  return { PurchasingGate: () => <Outlet />, RoleGuard: ({ children }: { children: ReactNode }) => children };
});
vi.mock('./pages/HomePage', () => ({ HomePage: stub('home') }));
vi.mock('./pages/BatchesPage', () => ({ BatchesPage: stub('batches') }));
vi.mock('./pages/BatchPage', () => ({ BatchPage: stub('batch') }));
vi.mock('./pages/AdminLayout', async () => {
  const { Outlet } = await import('react-router');
  return { AdminLayout: () => <Outlet /> };
});
vi.mock('./pages/RoleMappingsPage', () => ({ RoleMappingsPage: stub('role-mappings') }));
vi.mock('./pages/ReferenceRatesPage', () => ({ ReferenceRatesPage: stub('reference-rates') }));
vi.mock('./pages/VendorsPage', () => ({ VendorsPage: stub('vendors') }));
vi.mock('./pages/TeamShell', async () => {
  const { Outlet } = await import('react-router');
  return { TeamShell: () => <Outlet /> };
});
vi.mock('./pages/TeamOverview', () => ({ TeamOverview: stub('team-overview') }));
vi.mock('./pages/TeamMembersPage', () => ({ TeamMembersPage: stub('team-members') }));
vi.mock('./pages/settings/GeneralSettings', () => ({ GeneralSettings: stub('settings-general') }));
vi.mock('./pages/settings/SubgroupsSettings', () => ({ SubgroupsSettings: stub('settings-subgroups') }));
vi.mock('./pages/PurchasingLayout', () => ({ PurchasingLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock('./pages/PurchasingPage', () => ({ PurchasingPage: stub('purchasing') }));
vi.mock('./pages/VendorOrdersPage', () => ({ VendorOrdersPage: stub('vendor-orders') }));
vi.mock('./pages/VendorOrderPage', () => ({ VendorOrderPage: stub('vendor-order') }));
vi.mock('./pages/ReceivingLayout', async () => {
  const { Outlet } = await import('react-router');
  return { ReceivingLayout: () => <Outlet /> };
});
vi.mock('./pages/ReceivingPage', () => ({ ReceivingPage: stub('receiving') }));
vi.mock('./pages/DeliveriesPage', () => ({ DeliveriesPage: stub('deliveries') }));
vi.mock('./pages/DeliveryNewPage', () => ({ DeliveryNewPage: stub('delivery-new') }));
vi.mock('./pages/DeliveryPage', () => ({ DeliveryPage: stub('delivery') }));
vi.mock('./pages/PartsPage', async () => {
  const { RouteAnchor: Anchor } = await import('./components/RouteLinks');
  const { paths: p } = await import('./paths');
  const { useLocation: loc } = await import('react-router');
  return {
    PartsPage: () => (
      <>
        <p data-testid="page">{`parts ${loc().pathname}${loc().search}`}</p>
        <Anchor to={p.part('p 1')}>open part</Anchor>
      </>
    ),
  };
});
vi.mock('./pages/PartPage', () => ({ PartPage: stub('part') }));
vi.mock('./pages/PartNewPage', () => ({ PartNewPage: stub('part-new') }));
vi.mock('./pages/CompaniesPage', () => ({ CompaniesPage: stub('companies') }));
vi.mock('./pages/CompanyPage', () => ({ CompanyPage: stub('company') }));
vi.mock('./pages/CompanyNewPage', () => ({ CompanyNewPage: stub('company-new') }));

beforeAll(() => {
  void i18n.changeLanguage('en');
});

afterEach(() => {
  access.status = 'denied';
  access.partbook = 'granted';
  cleanup();
  window.history.replaceState(null, '', '/');
});

function renderAt(entry: string, basename = '/') {
  const router = createMemoryRouter(routes, { basename, initialEntries: [entry] });
  render(
    <I18nextProvider i18n={i18n}>
      <Provider>
        <RouterProvider router={router} />
      </Provider>
    </I18nextProvider>,
  );
  return router;
}

const page = () => screen.getByTestId('page').textContent;

describe('routes', () => {
  it.each([
    ['/parts', 'parts /parts'],
    ['/parts/new', 'part-new {} /parts/new'],
    ['/parts/42', 'part {"id":"42"} /parts/42'],
    ['/companies', 'companies {} /companies'],
    ['/companies/new', 'company-new {} /companies/new'],
    ['/companies/c1', 'company {"id":"c1"} /companies/c1'],
  ])('%s', (url, expected) => {
    renderAt(url);
    expect(page()).toBe(expected);
  });

  it.each([
    ['/batches', 'batches {} /batches'],
    ['/batches/42', 'batch {"id":"42"} /batches/42'],
    ['/purchasing', 'purchasing {} /purchasing'],
    ['/purchasing/vendors', 'vendors {} /admin/vendors'],
    ['/vendor-orders', 'vendor-orders {} /vendor-orders'],
    ['/vendor-orders/7', 'vendor-order {"id":"7"} /vendor-orders/7'],
    ['/receiving', 'receiving {} /receiving'],
    ['/deliveries', 'deliveries {} /deliveries'],
    ['/deliveries/new', 'delivery-new {} /deliveries/new'],
    ['/deliveries/d1', 'delivery {"id":"d1"} /deliveries/d1'],
    ['/admin', 'vendors {} /admin/vendors'],
    ['/admin/reference-rates', 'reference-rates {} /admin/reference-rates'],
    ['/admin/role-mappings', 'role-mappings {} /admin/role-mappings'],
    ['/teams/robotics', 'team-overview {"slug":"robotics"} /teams/robotics'],
    ['/teams/robotics/members', 'team-members {"slug":"robotics"} /teams/robotics/members'],
    ['/teams/robotics/settings', 'settings-general {"slug":"robotics"} /teams/robotics/settings'],
    ['/teams/robotics/settings/subgroups', 'settings-subgroups {"slug":"robotics"} /teams/robotics/settings/subgroups'],
    ['/teams/robotics/settings/members', 'team-members {"slug":"robotics"} /teams/robotics/settings/members'],
  ])('%s', async (url, expected) => {
    renderAt(url);
    // The purchasing pages are loaded when first shown.
    expect((await screen.findByTestId('page')).textContent).toBe(expected);
  });

  it('shows the home page at / to those purchasing grants', async () => {
    access.status = 'granted';
    const router = renderAt('/');
    expect((await screen.findByTestId('page')).textContent).toBe('home {} /');
    expect(router.state.location.pathname).toBe('/');
  });

  it('sends / to /parts otherwise', () => {
    const router = renderAt('/');
    expect(router.state.location.pathname).toBe('/parts');
    expect(page()).toBe('parts /parts');
  });

  it('sends / to /parts when purchasing fails and the catalog is granted', () => {
    access.status = 'error';
    const router = renderAt('/');
    expect(router.state.location.pathname).toBe('/parts');
  });

  it('waits at / for the catalog when purchasing fails first', () => {
    access.status = 'error';
    access.partbook = 'pending';
    const router = renderAt('/');
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it.each(['denied', 'error'])('shows the purchasing error with Retry at / when the catalog is %s', (partbook) => {
    access.status = 'error';
    access.partbook = partbook;
    const router = renderAt('/');
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('keeps the query string for pages that read it', () => {
    const router = renderAt('/parts?q=screw&status=all');
    expect(router.state.location.search).toBe('?q=screw&status=all');
    expect(page()).toBe('parts /parts?q=screw&status=all');
  });

  it('shows a not-found page inside the layout for unknown paths', () => {
    for (const url of ['/nope', '/vendors', '/reports', '/admin/x', '/parts/1/extra']) {
      renderAt(url);
      expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
      cleanup();
    }
  });
});

describe('basename', () => {
  it('maps toBasename from the Vite base path', () => {
    expect(toBasename('/')).toBe('/');
    expect(toBasename('/sub/')).toBe('/sub');
    expect(toBasename('/a/b//')).toBe('/a/b');
  });

  it('matches routes under the base path and serves the OIDC callback route', () => {
    renderAt('/sub/companies/c1', '/sub');
    expect(page()).toBe('company {"id":"c1"} /companies/c1');
    cleanup();
    renderAt('/sub/auth/callback', '/sub');
    expect(screen.getByText('Signing you in…')).toBeTruthy();
  });

  it('prefixes link hrefs with the base path, encodes segments and navigates client-side', async () => {
    const router = renderAt('/sub/parts', '/sub');
    const link = screen.getByRole('link', { name: 'open part' });
    expect(link.getAttribute('href')).toBe('/sub/parts/p%201');
    await act(async () => {
      fireEvent.click(link);
    });
    expect(router.state.location.pathname).toBe('/sub/parts/p%201');
    expect(page()).toBe('part {"id":"p 1"} /parts/p%201');
  });

  it('createAppRouter matches the browser URL under the base path', () => {
    window.history.replaceState(null, '', '/sub/parts/9?tab=items');
    const router = createAppRouter('/sub/');
    expect(router.basename).toBe('/sub');
    expect(router.state.location.pathname).toBe('/sub/parts/9');
    expect(router.state.location.search).toBe('?tab=items');
    expect(router.state.matches.at(-1)?.params).toEqual({ id: '9' });
    router.dispose();
  });
});

describe('RouteAnchor', () => {
  it('leaves modified clicks to the browser', () => {
    const router = createMemoryRouter([{ path: '*', element: <RouteAnchor to="/x">x</RouteAnchor> }], { initialEntries: ['/'] });
    render(
      <Provider>
        <RouterProvider router={router} />
      </Provider>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'x' }), { ctrlKey: true });
    expect(router.state.location.pathname).toBe('/');
  });
});
