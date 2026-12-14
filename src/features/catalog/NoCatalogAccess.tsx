import { StatusPage } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { LuShieldX } from 'react-icons/lu';

/** The whole page, when the part catalog denies the user the data the page is about. */
export function NoCatalogAccess() {
  const { t } = useTranslation();
  return <StatusPage icon={<LuShieldX />} title={t('auth:noCatalogAccess.title')} description={t('auth:noCatalogAccess.body')} />;
}
