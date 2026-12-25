import { ClampedText } from '../../components/ClampedText';
import { ProductLinkIcon } from '../../components/ProductLinkIcon';
import { safeHttpUrl } from './itemForm';
import { orderLabel } from '../labels';
import { Alert, Card, Flex, Link, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, type DataColumn, type DataSort } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuShoppingCart } from 'react-icons/lu';
import type { BatchItemWithLines as ItemWithLines } from '../../api/procurementHub/batches';
import type { Batch } from '../../api/procurementHub/types';
import { useBaseCurrency } from '../../api/procurementHub/meta';
import { formatMoney } from '../money';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { NeededBy } from './NeededBy';
import { itemNeededState } from './neededDate';
import { FulfillmentBadge } from './StatusBadges';

type Col = DataColumn<ItemWithLines>;

/**
 * Read-only purchasing progress of the batch's approved items: fulfillment, quantities and cost.
 * Purchasers act on the Purchasing page; this tab is how everyone else follows along.
 */
export function PurchasingTab({ batch, items }: { batch: Batch; items: ItemWithLines[] }) {
  const { t, i18n } = useTranslation('batches');
  const baseCurrency = useBaseCurrency();
  const [sortBy, setSortBy] = useState<DataSort['by']>(null);
  const columns: Col[] = [
    { key: 'name', header: t('item.name'), priority: 'primary', cell: (i) => (
      <>
        <Flex as="span" align="flex-start" gap="1.5">
          {safeHttpUrl(i.productUrl)
            ? <Link href={safeHttpUrl(i.productUrl)} target="_blank" rel="noopener noreferrer" color="fg" textUnderlineOffset="3px" minW="0"><ClampedText text={`#${i.seqNo} ${i.name}`} /></Link>
            : <ClampedText text={`#${i.seqNo} ${i.name}`} minW="0" />}
          <ProductLinkIcon url={i.productUrl} />
        </Flex>
        {i.external?.reason && <Text textStyle="xs" fontWeight="normal" color="fg.muted">{t('item.externalReason', { reason: i.external.reason })}</Text>}
        {i.unpurchasable?.reason && <Text textStyle="xs" fontWeight="normal" color="fg.muted">{t('item.unpurchasableReason', { reason: i.unpurchasable.reason })}</Text>}
      </>
    ) },
    { key: 'fulfillment', header: t('item.fulfillment'), cell: (i) => (i.fulfillment ? <FulfillmentBadge value={i.fulfillment} /> : null) },
    {
      key: 'neededBy', header: t('item.neededBy'), sortValue: (i) => i.neededBy || null,
      cell: (i) => (i.neededBy ? <NeededBy date={i.neededBy} state={itemNeededState(i)} /> : null),
    },
    { key: 'approver', header: t('item.approver'), priority: 'secondary', cell: (i) => i.approver?.displayName ?? null },
    { key: 'ordered', header: t('purchasingTab.ordered'), numeric: true, cell: (i) => `${i.orderedQuantity ?? '—'} / ${i.quantity}` },
    { key: 'received', header: t('purchasingTab.received'), numeric: true, cell: (i) => i.receivedQuantity ?? null },
    { key: 'toPurchase', header: t('purchasingTab.toPurchase'), numeric: true, cell: (i) => i.toPurchaseQuantity ?? null },
    {
      key: 'orders', header: t('purchasingTab.orders'),
      cell: (i) => (i.lines.length === 0 ? null : (
        <Stack gap="0">
          {i.lines.map((l) => (
            <RouteAnchor key={l.id} to={paths.vendorOrder(l.vendorOrderId)}>{`${orderLabel(l.vendorOrderNumber)} (${l.quantity})`}</RouteAnchor>
          ))}
        </Stack>
      )),
    },
    { key: 'cost', header: t('purchasingTab.cost'), numeric: true, cell: (i) => (i.costBase == null ? null : formatMoney(i.costBase, baseCurrency, i18n.language)) },
  ];
  const approved = items.filter((i) => i.status === 'approved');
  if (!batch.reviewConfirmation) return (
    <Alert.Root status="neutral">
      <Alert.Indicator />
      <Alert.Description>{t('purchasingTab.notConfirmed')}</Alert.Description>
    </Alert.Root>
  );
  if (approved.length === 0) {
    return (
      <Card.Root size="sm">
        <Card.Body><EmptyState icon={<LuShoppingCart />} title={t('purchasingTab.empty')} /></Card.Body>
      </Card.Root>
    );
  }
  return (
    <Stack gap="3">
      <Text color="fg.muted" textStyle="sm">{batch.reviewConfirmation.purchaseOutside ? t('purchasingTab.outside') : t('purchasingTab.hint')}</Text>
      <Text fontWeight="medium" data-testid="batch-cost">
        {t('purchasingTab.batchCost')}:{' '}
        {batch.costIncomplete ? t('purchasingTab.costIncomplete') : formatMoney(batch.costBase, baseCurrency, i18n.language)}
      </Text>
      <DataTable
        aria-label={t('tabs.purchasing')}
        rows={approved}
        getRowId={(i) => i.id}
        columns={columns}
        sort={{ by: sortBy, onChange: setSortBy }}
        emptyCell="—"
      />
    </Stack>
  );
}
