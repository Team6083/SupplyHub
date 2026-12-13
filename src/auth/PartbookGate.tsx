import { Button, Stack } from '@chakra-ui/react';
import { StatusPage } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuShieldX } from 'react-icons/lu';
import { ErrorAlert } from '../components/ErrorAlert';
import { PageSkeleton } from '../components/PageStates';
import { usePartbookAccess } from './useAccess';

/**
 * The part catalog section: its pages render only when partbook's GET /me says the user may use it. A user without a
 * role gets a "no access" page here while the rest of the app (and the navigation) keeps working; any other failure
 * shows the error with a retry.
 */
export function PartbookGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const access = usePartbookAccess();
  switch (access.status) {
    case 'pending':
      return <PageSkeleton />;
    case 'denied':
      return <StatusPage icon={<LuShieldX />} title={t('auth:noCatalogAccess.title')} description={t('auth:noCatalogAccess.body')} />;
    case 'error':
      return (
        <Stack gap="3">
          <ErrorAlert error={access.error} />
          <Button size="sm" variant="outline" alignSelf="start" onClick={access.retry}>{t('actions.retry')}</Button>
        </Stack>
      );
    case 'granted':
      return <>{children}</>;
  }
}
