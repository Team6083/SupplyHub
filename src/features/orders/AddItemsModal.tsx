import { Alert, Button, Dialog, Input, InputGroup, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, type DataColumn } from '@team6083/ui';
import { useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { LuSearch, LuShoppingCart } from 'react-icons/lu';
import type { QueueItem, VendorOrder } from '../../api/procurementHub/types';
import { useAddItemsToOrder, useQueue } from '../../api/procurementHub/vendorOrders';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ListSkeleton } from '../../components/PageStates';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { byNeededDate } from '../batches/neededDate';
import { QueueEstimate, QueueGroupLabel, QueueItemName } from './QueueCells';
import { useOrderLock, useReleaseOnClose, useReportError } from './useOrderLock';

interface Props {
  order: VendorOrder;
  open: boolean;
  onClose: () => void;
}

const groupKey = (i: QueueItem) => i.vendorId ?? '';

function Form({ order, onClose, errorRef }: Omit<Props, 'open'> & { errorRef: RefObject<unknown> }) {
  const { t } = useTranslation('purchasing');
  const queue = useQueue();
  const addTo = useAddItemsToOrder();
  // The version on opening, or what Load latest brought: never that of a background refetch.
  const [version, setVersion] = useState(order.version);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  // Items already on the order are never sent again (the server would refuse the retry).
  const [added, setAdded] = useState<string[]>([]);
  const [tried, setTried] = useState<QueueItem[]>([]);
  const lock = useOrderLock(order.id, (latest) => setVersion(latest.version), addTo.reset);
  useReportError(errorRef, addTo.error);

  // This order's vendor first, then items without a listed vendor, then the other vendors as the server orders them.
  const rank = (vendorId: string | null) => (vendorId === order.vendorId ? 0 : !vendorId ? 1 : 2);
  const groups = [...(queue.data ?? [])].sort((a, b) => rank(a.vendorId) - rank(b.vendorId));
  const groupOf = (key: string) => groups.find((g) => (g.vendorId ?? '') === key);
  const onOrder = new Set([...order.lines.map((l) => l.itemId), ...added]);
  const items = groups.flatMap((g) => byNeededDate(g.items)).filter((i) => !onOrder.has(i.id));
  const needle = search.trim().toLowerCase();
  const rows = needle
    ? items.filter((i) => [i.name, i.sku, i.vendorName, groupOf(groupKey(i))?.vendorName, i.teamName, `#${i.batchNumber} ${i.batchTitle}`]
      .some((text) => text?.toLowerCase().includes(needle)))
    : items;
  // Those the search hides stay selected; those that left the queue do not count.
  const selected = items.filter((i) => picked.includes(i.id));
  const otherVendor = selected.some((i) => i.vendorId && i.vendorId !== order.vendorId);
  const notAdded = tried.filter((i) => !added.includes(i.id));
  const draft = order.status === 'draft';

  const submit = () => {
    if (lock.locked) return;
    setTried(selected);
    const onAdded = (itemId: string) => {
      setAdded((cur) => [...cur, itemId]);
      setPicked((cur) => cur.filter((x) => x !== itemId));
    };
    addTo.mutate({ orderId: order.id, version, itemIds: selected.map((i) => i.id), onAdded }, { onSuccess: onClose });
  };

  const columns: DataColumn<QueueItem>[] = [
    { key: 'name', header: t('queue.item'), priority: 'primary', cell: (i) => <QueueItemName item={i} /> },
    { key: 'team', header: t('line.team'), cell: (i) => i.teamName },
    { key: 'batch', header: t('queue.batch'), cell: (i) => `#${i.batchNumber} ${i.batchTitle}` },
    { key: 'remaining', header: t('queue.remaining'), numeric: true, cell: (i) => <Text fontWeight="semibold">{i.toPurchaseQuantity}</Text> },
    { key: 'estimate', header: t('queue.estimate'), numeric: true, cell: (i) => <QueueEstimate item={i} /> },
  ];

  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          {queue.isPending && <ListSkeleton rows={6} />}
          {queue.error && <ErrorAlert error={queue.error} />}
          {queue.data && (
            <>
              <InputGroup startElement={<LuSearch />}>
                <Input type="search" aria-label={t('addItems.search')} placeholder={t('addItems.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
              </InputGroup>
              <DataTable
                aria-label={t('addItems.title')} rows={rows} columns={columns} getRowId={(i) => i.id}
                groupBy={groupKey}
                groupLabel={(key, groupRows) => <QueueGroupLabel group={groupOf(key)} count={groupRows.length} />}
                selection={{ selected: picked, onChange: setPicked }}
                emptyCell="—"
                empty={items.length
                  ? <EmptyState icon={<LuSearch />} title={t('addItems.noMatch')} />
                  : <EmptyState icon={<LuShoppingCart />} title={t('queue.empty')} description={t('queue.emptyHint')} />}
              />
            </>
          )}
        </Stack>
      </Dialog.Body>
      {/* Outside the scrolling body, so that they are seen beside the button however long the list is. */}
      <Stack gap="2" px="6" pt="2">
        {!draft && (
          <Alert.Root status="warning">
            <Alert.Indicator />
            <Alert.Description>{t('addItems.notDraft')}</Alert.Description>
          </Alert.Root>
        )}
        {otherVendor && (
          <Alert.Root status="info">
            <Alert.Indicator />
            <Alert.Description>{t('addItems.otherVendor', { vendor: order.vendorName })}</Alert.Description>
          </Alert.Root>
        )}
        {addTo.error && notAdded.length > 0 && <Text textStyle="sm" color="fg.error">{t('send.notAdded', { names: notAdded.map((i) => i.name).join(', ') })}</Text>}
        <ErrorAlert error={addTo.error} {...lock} />
      </Stack>
      <DialogFooter>
        <Button size="sm" loading={addTo.isPending} disabled={!draft || selected.length === 0 || lock.locked} onClick={submit}>{t('addItems.submit', { count: selected.length })}</Button>
      </DialogFooter>
    </>
  );
}

/** Pick items from the purchasing queue and add them to a draft order, one line each. */
export function AddItemsModal({ order, open, onClose }: Props) {
  const { t } = useTranslation('purchasing');
  const { error, close } = useReleaseOnClose(order.id, onClose);
  return (
    <AppDialog open={open} onClose={close} size="xl" title={t('addItems.title')}>
      <Form order={order} onClose={onClose} errorRef={error} />
    </AppDialog>
  );
}
