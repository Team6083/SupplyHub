import { Button } from '@chakra-ui/react';
import { NoAccessPage } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/AuthGate';

/** The whole page, when the part catalog denies the user the data the page is about (the standard no-access page). */
export function NoCatalogAccess() {
  const { t } = useTranslation();
  const { logout } = useSession();
  return (
    <NoAccessPage
      title={t('auth:noCatalogAccess.title')}
      description={t('auth:noCatalogAccess.body')}
      actions={<Button size="sm" variant="outline" onClick={() => void logout()}>{t('auth:noCatalogAccess.signOut')}</Button>}
    />
  );
}
