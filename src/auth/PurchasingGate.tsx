import { Button, Stack } from '@chakra-ui/react';
import { NoAccessPage } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { ErrorAlert } from '../components/ErrorAlert';
import { Forbidden, PageSkeleton } from '../components/PageStates';
import { isNotFound, NotFound } from '../pages/NotFound';
import { useSession } from './AuthGate';
import { isNoAccess, useBackendAccess } from './useAccess';
import { usePurchasingRoles, type PurchasingRoles } from './usePurchasingRoles';

/** The whole page, when the user has no access to purchasing (also when this deployment has none). */
export function NoPurchasingAccess() {
  const { t } = useTranslation();
  const { logout } = useSession();
  return (
    <NoAccessPage
      title={t('auth:noPurchasingAccess.title')}
      description={t('auth:noPurchasingAccess.body')}
      actions={<Button size="sm" variant="outline" onClick={() => void logout()}>{t('auth:noPurchasingAccess.signOut')}</Button>}
    />
  );
}

/**
 * The parent route of every purchasing page: the pages render (and send their requests) only once the backend's /me
 * granted the user; denied shows the no-access page, another failure the error with a retry.
 */
export function PurchasingGate({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  const access = useBackendAccess('procurementHub');
  switch (access.status) {
    case 'pending':
      return <PageSkeleton />;
    case 'denied':
      return <NoPurchasingAccess />;
    case 'error':
      return (
        <Stack gap="3">
          <ErrorAlert error={access.error} />
          <Button size="sm" variant="outline" alignSelf="start" onClick={access.retry}>{t('actions.retry')}</Button>
        </Stack>
      );
    case 'granted':
      return <>{children ?? <Outlet />}</>;
  }
}

/** Shows the page only when `allow` passes; meanwhile a skeleton, otherwise Forbidden. Queries inside never run for the wrong role. */
export function RoleGuard({ allow, description, children }: { allow: (roles: PurchasingRoles) => boolean; description?: string; children: ReactNode }) {
  const roles = usePurchasingRoles();
  if (roles.isPending) return <PageSkeleton />;
  if (!allow(roles)) return <Forbidden description={description} />;
  return <>{children}</>;
}

/** A purchasing page's primary data failed to load: NotFound for a 404, the no-access page for a 403 that denies the user. */
export function LoadError({ error }: { error: unknown }) {
  if (isNotFound(error)) return <NotFound />;
  if (isNoAccess(error)) return <NoPurchasingAccess />;
  return <ErrorAlert error={error} />;
}
