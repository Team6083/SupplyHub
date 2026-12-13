import { StatusPage } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuShieldX } from 'react-icons/lu';
import { usePartbookAccess } from '../../auth/useAccess';
import { RouteButton } from '../../components/RouteLinks';

/** A page for maintainers (creating records): everyone else gets a short "no permission" page. The server decides anyway. */
export function RequireMaintainer({ backTo, children }: { backTo: string; children: ReactNode }) {
  const { t } = useTranslation('parts');
  const access = usePartbookAccess();
  if (access.status !== 'granted') return null; // the section's gate shows the state
  if (!access.canWrite) {
    return (
      <StatusPage
        icon={<LuShieldX />}
        title={t('maintainerOnly.title')}
        description={t('maintainerOnly.body')}
        actions={<RouteButton to={backTo} variant="outline">{t('maintainerOnly.back')}</RouteButton>}
      />
    );
  }
  return <>{children}</>;
}
