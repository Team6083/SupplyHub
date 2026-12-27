import { Button, Stack } from '@chakra-ui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ServiceName } from '../configSchema';
import { ErrorAlert } from '../components/ErrorAlert';
import { ListSkeleton } from '../components/PageStates';
import { useBackendAccess } from './useAccess';

/**
 * A section of a page that shows one backend's data. It renders only when that backend's GET /me allows the user:
 * when denied it hides itself (the rest of the page still shows), on a failure it shows the error with a retry.
 * `pending` replaces the list-shaped skeleton where the section is smaller than a list.
 * The page's primary data is not wrapped in this: when that is denied the whole page shows "no access" instead.
 */
export function BackendSection({ service, pending, children }: { service: ServiceName; pending?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  const access = useBackendAccess(service);
  switch (access.status) {
    case 'pending':
      return pending ?? <ListSkeleton rows={2} />;
    case 'denied':
      return null;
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
