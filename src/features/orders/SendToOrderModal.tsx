import { Alert, Button, Dialog, Stack, Text } from '@chakra-ui/react';
import { useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeta } from '../../api/procurementHub/meta';
import { useAddItemsToOrder, useCreateOrder, useVendorOrderPage } from '../../api/procurementHub/vendorOrders';
import { useVendors } from '../../api/procurementHub/vendors';
import type { QueueItem } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { SelectField } from '../../components/ui/select';
import { useOrderLock, useReleaseOnClose, useReportError } from './useOrderLock';

interface Props {
  items: QueueItem[];
  /** The vendor the picked items are grouped under (empty for the "other" group). */
  vendorId: string;
  /** Teams with items to buy at this vendor, for the merge hint. */
  otherTeamCount: number;
  onClose: () => void;
  onDone: (orderId: string) => void;
  /** An item was added to the chosen order, whether or not the rest follow. */
  onAdded?: (itemId: string) => void;
}

function Form({ items, vendorId: initialVendor, otherTeamCount, onDone, onAdded, errorRef, onTarget }: Omit<Props, 'onClose'> & { errorRef: RefObject<unknown>; onTarget: (orderId: string) => void }) {
  const { t } = useTranslation('purchasing');
  const vendors = useVendors().data ?? [];
  const supported = useMeta().data?.supportedCurrencies ?? [];
  const [vendorId, setVendorId] = useState(initialVendor);
  const [currency, setCurrency] = useState('');
  // 'new', or a draft order with the version it had when picked (Load latest replaces it); null: pick again.
  const [picked, setPicked] = useState<'new' | { id: string; version: number } | null>('new');
  const target = picked === 'new' ? 'new' : (picked?.id ?? '');
  const drafts = useVendorOrderPage({ status: 'draft', vendorId }, undefined, !!vendorId);
  const draftOrders = drafts.data?.items ?? [];
  const create = useCreateOrder();
  const addTo = useAddItemsToOrder();
  const vendor = vendors.find((v) => v.id === vendorId);
  // Items already on an order are never sent again (the server would refuse the retry).
  const [added, setAdded] = useState<string[]>([]);
  const [tried, setTried] = useState<QueueItem[]>([]);
  const left = items.filter((i) => !added.includes(i.id));
  const itemIds = left.map((i) => i.id);
  const notAdded = tried.filter((i) => !added.includes(i.id));
  const busy = create.isPending || addTo.isPending;
  // Only an existing order is versioned. One that is no longer a draft has to be picked again.
  const lock = useOrderLock(target === 'new' ? '' : target, (latest) => setPicked(latest.status === 'draft' ? { id: latest.id, version: latest.version } : null), addTo.reset);
  useReportError(errorRef, addTo.error);
  const choose = (value: string) => {
    addTo.reset();
    create.reset();
    const order = draftOrders.find((o) => o.id === value);
    setPicked(value === 'new' ? 'new' : order ? { id: order.id, version: order.version } : null);
    onTarget(order?.id ?? '');
  };

  const submit = () => {
    if (picked === 'new') {
      create.mutate({ vendorId, currency: currency || undefined, itemIds }, { onSuccess: (o) => onDone(o.id) });
      return;
    }
    if (!picked || lock.locked) return;
    setTried(left);
    const added = (itemId: string) => {
      setAdded((cur) => [...cur, itemId]);
      onAdded?.(itemId);
    };
    addTo.mutate({ orderId: picked.id, version: picked.version, itemIds, onAdded: added }, { onSuccess: (o) => onDone(o.id) });
  };

  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          <Text>{t('send.items', { count: left.length })}</Text>
          {otherTeamCount > 1 && (
            <Alert.Root status="info">
              <Alert.Indicator />
              <Alert.Description>{t('send.mergeHint', { count: otherTeamCount })}</Alert.Description>
            </Alert.Root>
          )}
          <SelectField
            label={t('list.vendor')} value={vendorId} onChange={(v) => { setVendorId(v); choose('new'); }} placeholder={t('send.chooseVendor')}
            options={vendors.map((v) => ({ value: v.id, label: v.name }))}
          />
          <SelectField
            label={t('send.target')} value={target} onChange={choose} disabled={!vendorId}
            options={[{ value: 'new', label: t('send.newOrder') }, ...draftOrders.map((o) => ({ value: o.id, label: t('send.addTo', { number: o.number, count: o.lineCount }) }))]}
          />
          {target === 'new' && (
            <SelectField label={t('details.currency')} value={currency} onChange={setCurrency} placeholder={t('send.defaultCurrency', { currency: vendor?.defaultCurrency ?? '' })} options={supported} disabled={!vendorId} />
          )}
          {addTo.error && notAdded.length > 0 && <Text textStyle="sm" color="fg.error">{t('send.notAdded', { names: notAdded.map((i) => i.name).join(', ') })}</Text>}
          <ErrorAlert error={create.error ?? addTo.error} {...lock} />
        </Stack>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" loading={busy} disabled={!vendorId || !picked || lock.locked} onClick={submit}>{target === 'new' ? t('send.create') : t('send.add')}</Button>
      </DialogFooter>
    </>
  );
}

/** Choose a vendor and a new or draft order for the picked items, then open that order. */
export function SendToOrderModal({ open, ...rest }: Props & { open: boolean }) {
  const { t } = useTranslation('purchasing');
  // The draft order picked in the dialog, whose lock closing it releases.
  const [target, setTarget] = useState('');
  const { error, close } = useReleaseOnClose(target, rest.onClose);
  return (
    <AppDialog open={open} onClose={close} title={t('send.title')}>
      <Form {...rest} errorRef={error} onTarget={setTarget} />
    </AppDialog>
  );
}
