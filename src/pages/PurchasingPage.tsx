import { Badge, Button, Dialog, HStack, Link, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, SelectionBar, toaster, type DataColumn, type DataSort, type RowAction } from '@team6083/ui';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBan, LuCheck, LuShoppingCart } from 'react-icons/lu';
import type { QueueGroup, QueueItem } from '../api/procurementHub/types';
import { useItemAction } from '../api/procurementHub/batches';
import { useQueue, useReloadQueue } from '../api/procurementHub/vendorOrders';
import { itemKey } from '../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../api/useLoadLatest';
import { isVersionConflict, unlockConflict } from '../api/versioned';
import { ErrorAlert } from '../components/ErrorAlert';
import { ProductLinkIcon } from '../components/ProductLinkIcon';
import { ListSkeleton } from '../components/PageStates';
import { ReasonModal } from '../components/ReasonModal';
import { RouteAnchor } from '../components/RouteLinks';
import { AppDialog } from '../components/ui/dialog';
import { formatMoney } from '../features/money';
import { SendToOrderModal } from '../features/orders/SendToOrderModal';
import { VendorOrderView } from '../features/orders/VendorOrderView';
import { lineTotal } from '../features/batches/estimates';
import { safeHttpUrl } from '../features/batches/itemForm';
import { PriorityBadge } from '../features/batches/PriorityBadge';
import { NeededBy } from '../features/batches/NeededBy';
import { neededState } from '../features/batches/neededDate';
import { format } from '../features/batches/decimal';
import { paths } from '../paths';
import { StatusBadge } from '../components/StatusBadge';

/** Whether skipping the item stops buying what is left (something is already planned or ordered) rather than marking it unpurchasable. */
const skipsRemaining = (i: QueueItem) => i.orderedQuantity > 0 || i.plannedQuantity > 0;
const groupKey = (i: QueueItem) => i.vendorId ?? '';

/**
 * The purchasing overview: approved items still to buy, across teams and grouped by vendor. Pick items of one vendor,
 * create or extend a draft order, then fill the unit prices and place it in the dialog that opens, without leaving the page.
 */
export function PurchasingPage() {
  const { t, i18n } = useTranslation('purchasing');
  // The route lets only purchasers in (RoleGuard), so the queue request never ends in a 403.
  const queue = useQueue();
  const [picked, setPicked] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<DataSort['by']>(null);
  const [sending, setSending] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [marking, setMarking] = useState<QueueItem | null>(null);
  const [externalizing, setExternalizing] = useState<QueueItem | null>(null);
  const unbuy = useItemAction();
  // The item of the open dialog, as the user saw it when asking: its version is sent.
  const asked = marking ?? externalizing;
  const lockKey = itemKey(asked?.id ?? '');
  const reloadQueue = useReloadQueue();
  const closeAsk = () => {
    if (isVersionConflict(unbuy.error)) unlockConflict(lockKey);
    setMarking(null);
    setExternalizing(null);
  };
  const { locked, loading, loadLatest } = useLoadLatest(
    lockKey,
    // Wrapped, so that an item that has left the queue (null) differs from a failed fetch (undefined).
    async () => {
      const latest = await reloadQueue();
      return latest && { item: latest.flatMap((g) => g.items).find((i) => i.id === asked?.id) ?? null };
    },
    ({ item }) => {
      if (!item) {
        toaster.info({ title: t('queue.gone') });
        setMarking(null);
        setExternalizing(null);
        return;
      }
      setMarking((cur) => cur && item);
      setExternalizing((cur) => cur && item);
    },
    unbuy.reset,
  );
  useUnlockOnLeave(lockKey);
  const lockProps = { locked, loadingLatest: loading, onLoadLatest: () => void loadLatest() };

  const groups = useMemo(() => queue.data ?? [], [queue.data]);
  const items = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const groupOf = (key: string): QueueGroup | undefined => groups.find((g) => (g.vendorId ?? '') === key);
  const selected = items.filter((i) => picked.includes(i.id));
  const keys = new Set(selected.map(groupKey));
  const oneVendor = keys.size === 1;
  const selectedGroup = oneVendor ? groupOf([...keys][0] ?? '') : undefined;

  const columns: DataColumn<QueueItem>[] = [
    {
      key: 'name', header: t('queue.item'), priority: 'primary',
      cell: (i) => (
        <Stack gap="0">
          <HStack as="span" gap="1.5">
            {safeHttpUrl(i.productUrl)
              ? <Link href={safeHttpUrl(i.productUrl)} target="_blank" rel="noopener noreferrer" color="fg" textUnderlineOffset="3px">{`#${i.seqNo} ${i.name}`}</Link>
              : `#${i.seqNo} ${i.name}`}
            <ProductLinkIcon url={i.productUrl} />
            <PriorityBadge priority={i.priority} label={t(`teams:priority.default.${i.priority}`)} />
          </HStack>
          {i.sku && <Text textStyle="xs" color="fg.muted">{i.sku}</Text>}
          {/* Items grouped under "other" keep the vendor their requester typed. */}
          {!i.vendorId && i.vendorName && <Text textStyle="xs" color="fg.muted">{i.vendorName}</Text>}
        </Stack>
      ),
    },
    {
      // Everything in the queue still has something to buy, so a date is never moot here.
      key: 'neededBy', header: t('queue.neededBy'), sortValue: (i) => i.neededBy || null,
      cell: (i) => (i.neededBy ? <NeededBy date={i.neededBy} state={neededState(i.neededBy)} /> : null),
    },
    { key: 'approver', header: t('queue.approver'), priority: 'secondary', cell: (i) => i.approver?.displayName ?? null },
    { key: 'team', header: t('line.team'), priority: 'secondary', cell: (i) => i.teamName },
    { key: 'batch', header: t('queue.batch'), priority: 'secondary', cell: (i) => <RouteAnchor to={paths.batch(i.batchId)}>{`#${i.batchNumber} ${i.batchTitle}`}</RouteAnchor> },
    { key: 'remaining', header: t('queue.remaining'), numeric: true, cell: (i) => <Text fontWeight="semibold">{i.toPurchaseQuantity}</Text> },
    { key: 'requested', header: t('queue.requested'), numeric: true, priority: 'secondary', cell: (i) => i.quantity },
    {
      key: 'planned', header: t('queue.inOrders'), numeric: true,
      cell: (i) => (i.plannedQuantity > 0 ? t('queue.inOrdersValue', { draft: i.draftQuantity, placed: i.orderedQuantity }) : null),
    },
    {
      key: 'estimate', header: t('queue.estimate'), numeric: true,
      cell: (i) => formatMoney(format(lineTotal({ quantity: i.toPurchaseQuantity, estimatedUnitPrice: i.estimatedUnitPrice })), i.estimatedUnitPrice.currency, i18n.language),
    },
  ];
  const rowActions = (i: QueueItem): RowAction[] => {
    const out: RowAction[] = [{
      value: 'unbuy', icon: <LuBan />, danger: true,
      label: skipsRemaining(i) ? t('queue.skipRemaining') : t('queue.unpurchasable'),
      onSelect: () => { unbuy.reset(); setMarking(i); },
    }];
    // The backend refuses the mark while the item has order lines.
    if (i.plannedQuantity === 0) {
      out.push({ value: 'external', icon: <LuCheck />, label: t('queue.external'), onSelect: () => { unbuy.reset(); setExternalizing(i); } });
    }
    return out;
  };

  return (
    <Stack gap="4">
      {queue.isPending && <ListSkeleton rows={6} />}
      {queue.error && <ErrorAlert error={queue.error} />}
      {queue.data && (
        <DataTable
          aria-label={t('queue.title')} rows={items} columns={columns} getRowId={(i) => i.id}
          groupBy={groupKey}
          groupLabel={(key) => {
            const g = groupOf(key);
            return (
              <HStack gap="2" wrap="wrap">
                <Text fontWeight="semibold">{g?.vendorName || t('queue.other')}</Text>
                {g?.inactive && <Badge variant="outline">{t('queue.vendorInactive')}</Badge>}
                <Badge variant="subtle">{t('queue.itemCount', { count: g?.items.length ?? 0 })}</Badge>
                {(g?.teamIds.length ?? 0) > 1 && <StatusBadge tone="attention">{t('queue.mergeBadge', { count: g?.teamIds.length })}</StatusBadge>}
              </HStack>
            );
          }}
          selection={{ selected: picked, onChange: setPicked }}
          sort={{ by: sortBy, onChange: setSortBy }}
          rowActions={rowActions}
          emptyCell="—"
          empty={<EmptyState icon={<LuShoppingCart />} title={t('queue.empty')} description={t('queue.emptyHint')} />}
        />
      )}
      <SelectionBar count={selected.length} onClear={() => setPicked([])}>
        {!oneVendor && <Text textStyle="sm" color="fg.muted">{t('queue.oneVendor')}</Text>}
        <Button size="sm" disabled={!oneVendor} onClick={() => setSending(true)}>{t('queue.sendToOrder')}</Button>
      </SelectionBar>
      {sending && (
        <SendToOrderModal
          open items={selected} vendorId={selectedGroup?.vendorId ?? ''} otherTeamCount={selectedGroup?.teamIds.length ?? 0}
          onClose={() => setSending(false)}
          onAdded={(id) => setPicked((cur) => cur.filter((x) => x !== id))}
          onDone={(id) => { setSending(false); setPicked([]); setViewing(id); }}
        />
      )}
      <AppDialog open={!!viewing} onClose={() => setViewing(null)} size="xl" title={t('queue.orderDialog')}>
        <Dialog.Body>{viewing && <VendorOrderView key={viewing} id={viewing} embedded />}</Dialog.Body>
      </AppDialog>
      <ReasonModal
        open={!!marking} danger title={marking && skipsRemaining(marking) ? t('queue.skipRemaining') : t('queue.unpurchasable')}
        body={marking && t('queue.unpurchasableHelp', { name: marking.name })} reasonLabel={t('queue.reason')} confirmLabel={marking && skipsRemaining(marking) ? t('queue.skipRemaining') : t('queue.unpurchasable')}
        loading={unbuy.isPending} error={unbuy.error} onClose={closeAsk} {...lockProps}
        onConfirm={(reason) => marking && unbuy.mutate({ item: marking, action: 'unpurchasable', reason }, { onSuccess: () => setMarking(null) })}
      />
      <ReasonModal
        open={!!externalizing} title={t('queue.external')} body={externalizing && t('queue.externalHelp', { name: externalizing.name })}
        reasonLabel={t('queue.reason')} confirmLabel={t('queue.external')}
        loading={unbuy.isPending} error={externalizing ? unbuy.error : null} onClose={closeAsk} {...lockProps}
        onConfirm={(reason) => externalizing && unbuy.mutate({ item: externalizing, action: 'external', reason }, { onSuccess: () => setExternalizing(null) })}
      />
    </Stack>
  );
}
