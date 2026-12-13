import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider, createMemoryRouter, useLocation, useParams } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RouteAnchor } from './components/RouteLinks';
import { Provider } from './components/ui/provider';
import i18n from './i18n';
import { paths } from './paths';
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
vi.mock('./auth/PartbookGate', () => ({ PartbookGate: ({ children }: { children: ReactNode }) => children }));
vi.mock('./features/partbook/PartsPage', async () => {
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
vi.mock('./features/partbook/PartPage', () => ({ PartPage: stub('part') }));
vi.mock('./features/partbook/PartNewPage', () => ({ PartNewPage: stub('part-new') }));
vi.mock('./features/partbook/CompaniesPage', () => ({ CompaniesPage: stub('companies') }));
vi.mock('./features/partbook/CompanyPage', () => ({ CompanyPage: stub('company') }));
vi.mock('./features/partbook/CompanyNewPage', () => ({ CompanyNewPage: stub('company-new') }));

beforeAll(() => {
  void i18n.changeLanguage('en');
});

afterEach(() => {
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

  it('sends / to /parts', () => {
    const router = renderAt('/');
    expect(router.state.location.pathname).toBe('/parts');
    expect(page()).toBe('parts /parts');
  });

  it('keeps the query string for pages that read it', () => {
    const router = renderAt('/parts?q=screw&status=all');
    expect(router.state.location.search).toBe('?q=screw&status=all');
    expect(page()).toBe('parts /parts?q=screw&status=all');
  });

  it('shows a not-found page inside the layout for unknown paths, including the reserved procurement ones', () => {
    for (const url of ['/nope', '/vendors', '/batches', '/admin/x', '/parts/1/extra']) {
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

describe('paths', () => {
  it('builds the new-variant URL', () => {
    expect(paths.newVariant('a b')).toBe('/parts/new?variantOf=a%20b');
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
