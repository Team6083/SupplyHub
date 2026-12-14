import { StatusPage } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuShieldX } from 'react-icons/lu';
import { BackendSection } from '../../auth/BackendSection';
import { useBackendAccess } from '../../auth/useAccess';
import { RouteButton } from '../../components/RouteLinks';
import { NoCatalogAccess } from './NoCatalogAccess';

/**
 * A page for people who may change the catalog (creating records): everyone else gets a short "no permission" page,
 * and a user the catalog denies altogether gets its "no access" page. The server decides anyway.
 */
export function RequireMaintainer({ backTo, children }: { backTo: string; children: ReactNode }) {
  const { t } = useTranslation('parts');
  const access = useBackendAccess('partbook');
  if (access.status === 'denied') return <NoCatalogAccess />;
  return (
    <BackendSection service="partbook">
      {access.status === 'granted' && access.canWrite ? (
        children
      ) : (
        <StatusPage
          icon={<LuShieldX />}
          title={t('maintainerOnly.title')}
          description={t('maintainerOnly.body')}
          actions={<RouteButton size="sm" to={backTo} variant="outline">{t('maintainerOnly.back')}</RouteButton>}
        />
      )}
    </BackendSection>
  );
}
