import { Button, Dialog, Stack } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useMeta } from '../../api/procurementHub/meta';
import { useCreateOrder } from '../../api/procurementHub/vendorOrders';
import { useVendors } from '../../api/procurementHub/vendors';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { SelectField } from '../../components/ui/select';
import { paths } from '../../paths';

function Form({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('purchasing');
  const navigate = useNavigate();
  const vendors = useVendors().data ?? [];
  const supported = useMeta().data?.supportedCurrencies ?? [];
  const [vendorId, setVendorId] = useState('');
  const [currency, setCurrency] = useState('');
  const create = useCreateOrder();
  const vendor = vendors.find((v) => v.id === vendorId);
  const submit = () => create.mutate({ vendorId, currency: currency || undefined }, {
    onSuccess: (o) => {
      onClose();
      void navigate(paths.vendorOrder(o.id));
    },
  });

  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          <SelectField
            label={t('list.vendor')} required value={vendorId} onChange={(v) => { setVendorId(v); setCurrency(''); create.reset(); }} placeholder={t('send.chooseVendor')}
            options={vendors.map((v) => ({ value: v.id, label: v.name }))}
          />
          <SelectField label={t('details.currency')} value={currency} onChange={setCurrency} placeholder={t('send.defaultCurrency', { currency: vendor?.defaultCurrency ?? '' })} options={supported} disabled={!vendorId} />
          <ErrorAlert error={create.error} />
        </Stack>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" loading={create.isPending} disabled={!vendorId} onClick={submit}>{t('send.create')}</Button>
      </DialogFooter>
    </>
  );
}

/** A new empty draft order for a vendor, which is then opened. */
export function CreateOrderModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('purchasing');
  return (
    <AppDialog open={open} onClose={onClose} title={t('create.title')}>
      <Form onClose={onClose} />
    </AppDialog>
  );
}
