import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { usePurchasingRoles } from '../auth/usePurchasingRoles';
import { Forbidden, PageSkeleton } from '../components/PageStates';
import { SectionLayout } from '../components/SectionLayout';
import { useMeta } from '../api/procurementHub/meta';
import { paths } from '../paths';

/**
 * /admin/*: the Admin section, with the tabs the user may use: vendors (purchasers and system admins), reference rates,
 * role mappings (system admins). Everyone may read the reference rates; the rest is forbidden.
 */
export function AdminLayout() {
  const { t } = useTranslation();
  const access = usePurchasingRoles();
  const { pathname } = useLocation();
  const base = useMeta().data?.baseCurrency ?? '';
  if (access.isPending) return <PageSkeleton />;
  const rates = { to: paths.referenceRates, label: t('nav.rates'), description: t('admin:rates.intro', { base }) };
  if (access.canEditVendors && (access.isSystemAdmin || !pathname.startsWith(paths.roleMappings))) {
    return (
      <SectionLayout
        title={t('nav.admin')}
        tabs={[
          { to: paths.adminVendors, label: t('nav.vendors'), description: t('admin:vendors.intro') },
          rates,
          ...(access.isSystemAdmin ? [{ to: paths.roleMappings, label: t('nav.roleMappings'), description: t('admin:intro') }] : []),
        ]}
      />
    );
  }
  if (pathname.startsWith(paths.referenceRates)) return <SectionLayout title={t('nav.rates')} tabs={[rates]} />;
  return <Forbidden />;
}
