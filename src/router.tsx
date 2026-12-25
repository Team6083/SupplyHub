import { Alert, Button, Spinner, Stack } from '@chakra-ui/react';
import { StatusPage } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, createBrowserRouter, useRouteError, type RouteObject } from 'react-router';
import { AppFrame } from './components/AppFrame';
import { ErrorAlert } from './components/ErrorAlert';
import { ChunkLoadError, lazyPage } from './components/lazyPage';
import { PageSkeleton } from './components/PageStates';
import { PurchasingGate, RoleGuard } from './auth/PurchasingGate';
import { useBackendAccess } from './auth/useAccess';
import { BASE_PATH } from './config';
import { CompaniesPage } from './pages/CompaniesPage';
import { CompanyNewPage } from './pages/CompanyNewPage';
import { CompanyPage } from './pages/CompanyPage';
import { NotFound } from './pages/NotFound';
import { PartNewPage } from './pages/PartNewPage';
import { PartPage } from './pages/PartPage';
import { PartsPage } from './pages/PartsPage';
import { paths } from './paths';

// The purchasing pages are fetched when first shown; the catalog pages are in the main bundle.
const AdminLayout = lazyPage(() => import('./pages/AdminLayout').then((m) => m.AdminLayout));
const BatchPage = lazyPage(() => import('./pages/BatchPage').then((m) => m.BatchPage));
const BatchesPage = lazyPage(() => import('./pages/BatchesPage').then((m) => m.BatchesPage));
const DeliveriesPage = lazyPage(() => import('./pages/DeliveriesPage').then((m) => m.DeliveriesPage));
const DeliveryNewPage = lazyPage(() => import('./pages/DeliveryNewPage').then((m) => m.DeliveryNewPage));
const DeliveryPage = lazyPage(() => import('./pages/DeliveryPage').then((m) => m.DeliveryPage));
const HomePage = lazyPage(() => import('./pages/HomePage').then((m) => m.HomePage));
const PurchasingLayout = lazyPage(() => import('./pages/PurchasingLayout').then((m) => m.PurchasingLayout));
const PurchasingPage = lazyPage(() => import('./pages/PurchasingPage').then((m) => m.PurchasingPage));
const ReceivingPage = lazyPage(() => import('./pages/ReceivingPage').then((m) => m.ReceivingPage));
const ReferenceRatesPage = lazyPage(() => import('./pages/ReferenceRatesPage').then((m) => m.ReferenceRatesPage));
const RoleMappingsPage = lazyPage(() => import('./pages/RoleMappingsPage').then((m) => m.RoleMappingsPage));
const GeneralSettings = lazyPage(() => import('./pages/settings/GeneralSettings').then((m) => m.GeneralSettings));
const SubgroupsSettings = lazyPage(() => import('./pages/settings/SubgroupsSettings').then((m) => m.SubgroupsSettings));
const TeamMembersPage = lazyPage(() => import('./pages/TeamMembersPage').then((m) => m.TeamMembersPage));
const TeamOverview = lazyPage(() => import('./pages/TeamOverview').then((m) => m.TeamOverview));
const TeamShell = lazyPage(() => import('./pages/TeamShell').then((m) => m.TeamShell));
const VendorOrderPage = lazyPage(() => import('./pages/VendorOrderPage').then((m) => m.VendorOrderPage));
const VendorOrdersPage = lazyPage(() => import('./pages/VendorOrdersPage').then((m) => m.VendorOrdersPage));

/**
 * `/`: the home page (my tasks and teams) for those purchasing grants; the parts list for everyone else. When
 * purchasing fails, the parts list too if the catalog grants the user, otherwise the error with a retry.
 */
function HomeRoute() {
  const { t } = useTranslation();
  const access = useBackendAccess('procurementHub');
  const catalog = useBackendAccess('partbook');
  switch (access.status) {
    case 'pending':
      return <PageSkeleton />;
    case 'denied':
      return <Navigate to={paths.parts} replace />;
    case 'error':
      if (catalog.status === 'pending') return <PageSkeleton />;
      if (catalog.status === 'granted') return <Navigate to={paths.parts} replace />;
      return (
        <Stack gap="3">
          <ErrorAlert error={access.error} />
          <Button size="sm" variant="outline" alignSelf="start" onClick={access.retry}>{t('actions.retry')}</Button>
        </Stack>
      );
    case 'granted':
      return <HomePage />;
  }
}

/** /purchasing is for purchasers only; the queue request is never made for anyone else (it would answer 403). */
function PurchasingQueue() {
  const { t } = useTranslation('purchasing');
  return <RoleGuard allow={(a) => a.isPurchaser} description={t('queue.purchasersOnly')}><PurchasingPage /></RoleGuard>;
}

/** The workbench and the deliveries list are for purchasers, receivers and system admins; nothing is asked for anyone else. */
function ReceivingOnly() {
  const { t } = useTranslation('receiving');
  return <RoleGuard allow={(a) => a.canSeeReceiving} description={t('access.denied')}><Outlet /></RoleGuard>;
}

function Layout() {
  return (
    <AppFrame>
      <Outlet />
    </AppFrame>
  );
}

/** Errors thrown while rendering a page stay inside the layout instead of replacing the app. */
export function RouteError() {
  const { t } = useTranslation();
  const error = useRouteError();
  if (error instanceof ChunkLoadError) {
    return (
      <Stack gap="3">
        <Alert.Root status="error" role="alert">
          <Alert.Indicator />
          <Alert.Description>{t('chunkError.body')}</Alert.Description>
        </Alert.Root>
        <Button size="sm" variant="outline" alignSelf="start" onClick={() => window.location.reload()}>{t('chunkError.reload')}</Button>
      </Stack>
    );
  }
  return <ErrorAlert error={error} />;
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
          { path: '/', element: <HomeRoute /> },
          { path: '/parts', element: <PartsPage /> },
          // /parts/new is matched before /parts/:id
          { path: '/parts/new', element: <PartNewPage /> },
          { path: '/parts/:id', element: <PartPage /> },
          { path: '/companies', element: <CompaniesPage /> },
          { path: '/companies/new', element: <CompanyNewPage /> },
          { path: '/companies/:id', element: <CompanyPage /> },
          // Vendors are managed from the companies; the old addresses lead there.
          { path: '/admin/vendors', element: <Navigate to={paths.companies} replace /> },
          { path: '/purchasing/vendors', element: <Navigate to={paths.companies} replace /> },
          {
            element: <PurchasingGate />,
            children: [
              {
                element: <PurchasingLayout />,
                children: [
                  { path: '/batches', element: <BatchesPage /> },
                  { path: '/purchasing', element: <PurchasingQueue /> },
                  { path: '/vendor-orders', element: <VendorOrdersPage /> },
                  {
                    element: <ReceivingOnly />,
                    children: [
                      { path: '/receiving', element: <ReceivingPage /> },
                      { path: '/deliveries', element: <DeliveriesPage /> },
                    ],
                  },
                ],
              },
              { path: '/batches/:id', element: <BatchPage /> },
              { path: '/vendor-orders/:id', element: <VendorOrderPage /> },
              { path: '/deliveries/new', element: <DeliveryNewPage /> },
              { path: '/deliveries/:id', element: <DeliveryPage /> },
              {
                path: '/teams/:slug',
                element: <TeamShell />,
                children: [
                  { index: true, element: <TeamOverview /> },
                  { path: 'members', element: <TeamMembersPage /> },
                  { path: 'settings', element: <GeneralSettings /> },
                  { path: 'settings/subgroups', element: <SubgroupsSettings /> },
                  { path: 'settings/members', element: <TeamMembersPage /> },
                ],
              },
              {
                path: '/admin',
                element: <AdminLayout />,
                children: [
                  { index: true, element: <Navigate to="reference-rates" replace /> },
                  { path: 'reference-rates', element: <ReferenceRatesPage /> },
                  { path: 'role-mappings', element: <RoleMappingsPage /> },
                ],
              },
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
