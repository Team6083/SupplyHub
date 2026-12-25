import { toaster } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import type { Vendor } from '../../api/procurementHub/types';
import { usePutVendor } from '../../api/procurementHub/vendors';

/** Links a company to an existing vendor: PUT /vendors/{id} with the vendor's current fields plus the company id. */
export function useLinkCompany() {
  const { t } = useTranslation('admin');
  const put = usePutVendor();
  const link = (vendor: Vendor, companyId: string, onLinked?: () => void) =>
    put.mutate({
      vendor,
      body: {
        name: vendor.name, aliases: vendor.aliases, defaultCurrency: vendor.defaultCurrency, website: vendor.website,
        notes: vendor.notes, active: vendor.active, partbookCompanyId: companyId,
      },
    }, { onSuccess: () => { toaster.success({ title: t('vendors.linkedToast') }); onLinked?.(); } });
  return { link, isPending: put.isPending, error: put.error, reset: put.reset };
}
