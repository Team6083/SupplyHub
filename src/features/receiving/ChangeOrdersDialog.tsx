import { Button, Dialog, Stack } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useReloadDelivery, useSetDeliveryVendorOrders } from '../../api/procurementHub/deliveries';
import { deliveryKey } from '../../api/procurementHub/recordKeys';
import type { Delivery } from '../../api/procurementHub/types';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { DeliveryError } from './DeliveryError';
import { OrderPicker } from './OrderPicker';

/** Seeded from the delivery as it was when the dialog opened, whose version is sent; Load latest replaces both. */
function Form({ delivery, onClose }: { delivery: Delivery; onClose: () => void }) {
  const { t } = useTranslation('receiving');
  const [base, setBase] = useState({ delivery, load: 0 });
  const [picked, setPicked] = useState(delivery.vendorOrders);
  const save = useSetDeliveryVendorOrders(delivery.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    deliveryKey(delivery.id),
    useReloadDelivery(delivery.id),
    (latest) => {
      setBase((b) => ({ delivery: latest, load: b.load + 1 }));
      setPicked(latest.vendorOrders);
    },
    save.reset,
  );
  // Closing the dialog releases a conflict lock.
  useUnlockOnLeave(deliveryKey(delivery.id));
  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          <OrderPicker key={base.load} value={picked} onChange={setPicked} />
          <DeliveryError error={save.error} locked={locked} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter>
        <Button
          size="sm" loading={save.isPending} disabled={locked || !!base.delivery.voided}
          onClick={() => save.mutate({ vendorOrderIds: picked.map((o) => o.id), version: base.delivery.version }, { onSuccess: onClose })}
        >
          {t('orders.save')}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Changes the vendor orders of a saved delivery. */
export function ChangeOrdersDialog({ delivery, onClose }: { delivery: Delivery | null; onClose: () => void }) {
  const { t } = useTranslation('receiving');
  return (
    <AppDialog open={!!delivery} onClose={onClose} title={t('orders.title')}>
      {delivery && <Form delivery={delivery} onClose={onClose} />}
    </AppDialog>
  );
}
