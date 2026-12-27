import { Badge, HStack, Link, Stack, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import type { QueueGroup, QueueItem } from '../../api/procurementHub/types';
import { ProductLinkIcon } from '../../components/ProductLinkIcon';
import { StatusBadge } from '../../components/StatusBadge';
import { format } from '../batches/decimal';
import { lineTotal } from '../batches/estimates';
import { safeHttpUrl } from '../batches/itemForm';
import { NeededBy } from '../batches/NeededBy';
import { neededState } from '../batches/neededDate';
import { PriorityBadge } from '../batches/PriorityBadge';
import { CopyableCode } from '../catalog/display';
import { formatMoney } from '../money';

/** How a purchasing queue item is named: number and name, priority, SKU, needed-by date and a typed vendor. */
export function QueueItemName({ item: i }: { item: QueueItem }) {
  const { t } = useTranslation('purchasing');
  return (
    <Stack gap="0">
      {/* Above the copy button of the SKU below, whose hit area reaches into this line. */}
      <HStack as="span" gap="1.5" position="relative" zIndex="1" w="fit-content" maxW="full">
        {safeHttpUrl(i.productUrl)
          ? <Link href={safeHttpUrl(i.productUrl)} target="_blank" rel="noopener noreferrer" color="fg" textUnderlineOffset="3px">{`#${i.seqNo} ${i.name}`}</Link>
          : `#${i.seqNo} ${i.name}`}
        <ProductLinkIcon url={i.productUrl} />
        <PriorityBadge priority={i.priority} label={t(`teams:priority.default.${i.priority}`)} />
      </HStack>
      {i.sku && <Text textStyle="xs" color="fg.muted"><CopyableCode value={i.sku} /></Text>}
      {/* Everything in the queue still has something to buy, so a date is never moot here. */}
      {i.neededBy && <NeededBy date={i.neededBy} state={neededState(i.neededBy)} />}
      {/* Items grouped under "other" keep the vendor their requester typed. */}
      {!i.vendorId && i.vendorName && <Text textStyle="xs" color="fg.muted">{i.vendorName}</Text>}
    </Stack>
  );
}

/** The estimated price of what is left to buy. */
export function QueueEstimate({ item: i }: { item: QueueItem }) {
  const { i18n } = useTranslation();
  return formatMoney(format(lineTotal({ quantity: i.toPurchaseQuantity, estimatedUnitPrice: i.estimatedUnitPrice })), i.estimatedUnitPrice.currency, i18n.language);
}

/** The heading of a vendor's group; `count` is that of the items listed under it. */
export function QueueGroupLabel({ group: g, count }: { group: QueueGroup | undefined; count: number }) {
  const { t } = useTranslation('purchasing');
  return (
    <HStack gap="2" wrap="wrap">
      <Text fontWeight="semibold">{g?.vendorName || t('queue.other')}</Text>
      {g?.inactive && <Badge variant="outline">{t('queue.vendorInactive')}</Badge>}
      <Badge variant="subtle">{t('queue.itemCount', { count })}</Badge>
      {(g?.teamIds.length ?? 0) > 1 && <StatusBadge tone="attention">{t('queue.mergeBadge', { count: g?.teamIds.length })}</StatusBadge>}
    </HStack>
  );
}
