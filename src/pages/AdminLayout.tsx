import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { usePurchasingRoles } from '../auth/usePurchasingRoles';
import { Forbidden, PageSkeleton } from '../components/PageStates';
import { SectionLayout } from '../components/SectionLayout';
import { useMeta } from '../api/procurementHub/meta';
import { paths } from '../paths';

/**
 * /admin/*: system admins get the Admin section with reference rates and role mappings as tabs. Everyone else may read
 * the reference rates, shown alone; the rest is forbidden.
 */
export function AdminLayout() {
  const { t } = useTranslation();
  const access = usePurchasingRoles();
  const { pathname } = useLocation();
  const base = useMeta().data?.baseCurrency ?? '';
  if (access.isPending) return <PageSkeleton />;
  const rates = { to: paths.referenceRates, label: t('nav.rates'), description: t('admin:rates.intro', { base }) };
  if (access.isSystemAdmin) {
    return <SectionLayout title={t('nav.admin')} tabs={[rates, { to: paths.roleMappings, label: t('nav.roleMappings'), description: t('admin:intro') }]} />;
  }
  if (pathname.startsWith(paths.referenceRates)) return <SectionLayout title={t('nav.rates')} tabs={[rates]} />;
  return <Forbidden />;
}
