import { Button, Dialog, Stack, Text } from '@chakra-ui/react';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuLink } from 'react-icons/lu';
import type { Company } from '../../api/partbook/generated/model';
import { vendorKey } from '../../api/procurementHub/recordKeys';
import type { Vendor } from '../../api/procurementHub/types';
import { useReloadVendor } from '../../api/procurementHub/vendors';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { CompanyForm } from '../companies/CompanyForm';
import { useLinkCompany } from './useLinkCompany';

function Inner({ vendor, onClose }: { vendor: Vendor; onClose: () => void }) {
  const { t } = useTranslation('admin');
  // The row the dialog was opened with, or what Load latest brought: its fields and version are sent.
  const [base, setBase] = useState(vendor);
  // Set once the company exists: from then on only the link is left to do, so it is never created twice.
  const [company, setCompany] = useState<Company | null>(null);
  const linker = useLinkCompany();
  const { locked, loading, loadLatest } = useLoadLatest(vendorKey(vendor.id), useReloadVendor(vendor.id), ({ vendor: latest }) => {
    if (!latest) {
      toaster.info({ title: t('vendors.gone') });
      return onClose();
    }
    setBase(latest);
  }, linker.reset);

  if (!company) {
    return (
      <CompanyForm
        company={null} supplierRequired quiet onCancel={onClose}
        initial={{ name: vendor.name, aliases: vendor.aliases.join('\n'), website: vendor.website, description: vendor.notes, currency: vendor.defaultCurrency, roles: ['supplier'] }}
        onSaved={(c) => { setCompany(c); linker.link(base, c.id, onClose); }}
      />
    );
  }
  // Linking would move the vendor away from the company it has got meanwhile.
  const taken = !!base.partbookCompanyId && base.partbookCompanyId !== company.id;
  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          {!linker.isPending && <Text>{t('vendors.createdNotLinked', { name: company.name })}</Text>}
          {taken && <Text fontSize="sm" color="fg.warning">{t('vendors.linkedElsewhere', { name: base.name })}</Text>}
          <ErrorAlert error={linker.error} locked={locked} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" loading={linker.isPending} disabled={locked || taken} onClick={() => linker.link(base, company.id, onClose)}>
          <LuLink />{t('vendors.linkAgain')}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * Adds a vendor to the company list; open while `vendor` is set. The company form starts with the vendor's details, its
 * notes as the description, and the new company is then linked to the vendor.
 */
export function AddCompanyDialog({ vendor, onClose }: { vendor: Vendor | null; onClose: () => void }) {
  const { t } = useTranslation('admin');
  // Closing the dialog releases a conflict lock.
  const close = () => {
    if (vendor) unlockConflict(vendorKey(vendor.id));
    onClose();
  };
  return (
    <AppDialog open={!!vendor} onClose={close} title={t('vendors.addCompany')}>
      {vendor && <Inner vendor={vendor} onClose={close} />}
    </AppDialog>
  );
}
