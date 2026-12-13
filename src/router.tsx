import { Spinner } from '@chakra-ui/react';
import { StatusPage } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, createBrowserRouter, useRouteError, type RouteObject } from 'react-router';
import { AppFrame } from './components/AppFrame';
import { ErrorAlert } from './components/ErrorAlert';
import { NotFound } from './components/PageStates';
import { BASE_PATH } from './config';
import { PartbookGate } from './auth/PartbookGate';
import { CompaniesPage } from './features/partbook/CompaniesPage';
import { CompanyNewPage } from './features/partbook/CompanyNewPage';
import { CompanyPage } from './features/partbook/CompanyPage';
import { PartNewPage } from './features/partbook/PartNewPage';
import { PartPage } from './features/partbook/PartPage';
import { PartsPage } from './features/partbook/PartsPage';
import { paths } from './paths';

function Layout() {
  return (
    <AppFrame>
      <Outlet />
    </AppFrame>
  );
}

/** The part catalog section: its pages wait for partbook's GET /me (see PartbookGate). */
function PartbookSection() {
  return (
    <PartbookGate>
      <Outlet />
    </PartbookGate>
  );
}

/** Errors thrown while rendering a page stay inside the layout instead of replacing the app. */
function RouteError() {
  return <ErrorAlert error={useRouteError()} />;
}

function Callback() {
  const { t } = useTranslation('auth');
  return <StatusPage minH="100vh" icon={<Spinner />} title={t('signingIn')} />;
}

/** The route tree. Paths are relative to the basename. */
export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { path: '/', element: <Navigate to={paths.parts} replace /> },
          {
            element: <PartbookSection />,
            children: [
              { path: '/parts', element: <PartsPage /> },
              // /parts/new is matched before /parts/:id
              { path: '/parts/new', element: <PartNewPage /> },
              { path: '/parts/:id', element: <PartPage /> },
              { path: '/companies', element: <CompaniesPage /> },
              { path: '/companies/new', element: <CompanyNewPage /> },
              { path: '/companies/:id', element: <CompanyPage /> },
            ],
          },
          { path: '/auth/callback', element: <Callback /> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
];

/** react-router's basename for a Vite base path: "/" → "/", "/sub/" → "/sub". */
export function toBasename(base: string): string {
  return base.replace(/\/+$/, '') || '/';
}

export function createAppRouter(base = BASE_PATH) {
  return createBrowserRouter(routes, { basename: toBasename(base) });
}
