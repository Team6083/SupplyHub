import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePurchasingRoles } from '../auth/usePurchasingRoles';
import { SectionLayout, type SectionTab } from '../components/SectionLayout';
import { paths } from '../paths';

/**
 * The Purchasing section: the queue and vendor orders as tabs (the vendor list is under Admin). Team members reach only
 * the vendor orders holding their lines, so for them the section is that one page.
 */
export function PurchasingLayout({ children }: { children?: ReactNode }) {
  const { t } = useTranslation('purchasing');
  const { isPurchaser } = usePurchasingRoles();
  const orders: SectionTab = { to: paths.vendorOrders, label: t('list.title'), description: t(isPurchaser ? 'list.introAll' : 'list.intro') };
  const tabs: SectionTab[] = isPurchaser
    ? [
        { to: paths.purchasing, label: t('queue.tab'), description: t('queue.intro') },
        orders,
      ]
    : [orders];
  return <SectionLayout title={t('common:nav.purchasing')} tabs={tabs}>{children}</SectionLayout>;
}
