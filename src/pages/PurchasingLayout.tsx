import { useTranslation } from 'react-i18next';
import { LuPlus } from 'react-icons/lu';
import { Outlet, useLocation } from 'react-router';
import { usePurchasingRoles } from '../auth/usePurchasingRoles';
import { RouteButton } from '../components/RouteLinks';
import { SectionActions, SectionLayout, type SectionTab } from '../components/SectionLayout';
import { paths } from '../paths';

/**
 * The Purchasing section: batches, the queue (purchasers), vendor orders and receiving (those who may see it) as
 * URL-routed tabs. Those without a role that reads every order (purchaser, receiver, system admin) get only the vendor
 * orders holding their team's lines and those they are a buyer of.
 */
export function PurchasingLayout() {
  const { t } = useTranslation(['purchasing', 'receiving']);
  const { isPurchaser, canReceive, canSeeReceiving } = usePurchasingRoles();
  const { pathname } = useLocation();
  const onDeliveries = pathname.startsWith(paths.deliveries);
  const tabs: SectionTab[] = [
    { to: paths.batches, label: t('common:pages.batches') },
    ...(isPurchaser ? [{ to: paths.purchasing, label: t('queue.tab'), description: t('queue.intro') }] : []),
    { to: paths.vendorOrders, label: t('list.title'), description: t(isPurchaser ? 'list.introAll' : 'list.intro') },
    ...(canSeeReceiving
      ? [{ to: paths.receiving, label: t('receiving:receiving.title'), description: t(onDeliveries ? 'receiving:list.intro' : 'receiving:receiving.intro'), match: [paths.deliveries] }]
      : []),
  ];
  return (
    <SectionLayout title={t('common:nav.purchasing')} tabs={tabs}>
      {canReceive && (onDeliveries || pathname.startsWith(paths.receiving)) && (
        <SectionActions><RouteButton size="sm" to={paths.newDelivery}><LuPlus />{t('receiving:box.title')}</RouteButton></SectionActions>
      )}
      <Outlet />
    </SectionLayout>
  );
}
