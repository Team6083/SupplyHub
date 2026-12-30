import { Badge, Card, HStack, Stack, StackSeparator, Text } from '@chakra-ui/react';
import { EmptyState } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuCircleCheckBig } from 'react-icons/lu';
import { useMyTasks } from '../../api/procurementHub/batches';
import type { Batch } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ListSkeleton } from '../../components/PageStates';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { batchLabel } from '../labels';
import { StatusBadge } from '../../components/StatusBadge';

interface Task {
  key: string;
  to: string;
  label: string;
  /** What to do there, where the label is only a name. */
  kind?: string;
  badges?: ReactNode;
  comment?: string;
}

/**
 * The home page's tasks, one list: batch work (proposals, reviews, returned items), the vendor orders the user is to
 * buy and, for purchasers and receivers, the purchasing and receiving work. The page header already says 首頁, so the list carries no title of its own.
 */
export function MyTasksCard() {
  const { t } = useTranslation('teams');
  const { t: tb } = useTranslation('batches');
  const tasks = useMyTasks();
  const d = tasks.data;

  if (tasks.isPending) return <ListSkeleton rows={3} />;
  if (tasks.error) return <ErrorAlert error={tasks.error} />;

  const attention = (text: string) => <StatusBadge tone="attention">{text}</StatusBadge>;
  const batchTask = (kind: string, b: Batch, badges?: ReactNode): Task => ({ key: `${kind}:${b.id}`, to: paths.batch(b.id), label: batchLabel(b), kind: tb(`tasks.${kind}`), badges });
  /** A task that is only a count (buying, purchasing and receiving work): one row linking to where it is done. */
  const countTask = (kind: string, to: string, count: number | undefined, mine?: number): Task[] =>
    count
      ? [{
          key: kind, to, label: tb(`tasks.${kind}Link`),
          badges: (
            <>
              <Badge fontVariantNumeric="tabular-nums">{count}</Badge>
              {!!mine && <Badge variant="outline" fontVariantNumeric="tabular-nums">{tb('tasks.ownedMine', { count: mine })}</Badge>}
            </>
          ),
        }]
      : [];

  const rows: Task[] = [
    ...(d?.proposalDrafts ?? []).map((x) => batchTask('drafts', x.batch)),
    ...(d?.proposalsToHandle ?? []).map((x) => batchTask('proposals', x.batch)),
    ...(d?.itemsToReview ?? []).map((x) => batchTask('review', x.batch, attention(tb('tasks.pendingCount', { count: x.count })))),
    ...(d?.returnedItems ?? []).map((i) => ({ key: `returned:${i.id}`, to: paths.batch(i.batchId), label: `#${i.seqNo} ${i.name}`, kind: tb('tasks.returned'), comment: i.review?.comment })),
    ...(d?.reviewsToConfirm ?? []).map((x) => batchTask('confirm', x.batch, attention(tb('tasks.confirmCount', { count: x.count })))),
    ...(d?.itemsToPurchase ?? []).map((v) => ({
      key: `purchase:${v.vendorId ?? 'other'}`, to: paths.purchasing, label: v.vendor ?? tb('tasks.noVendor'), kind: tb('tasks.purchase'),
      badges: (
        <>
          {v.inactive && <Badge variant="outline">{tb('tasks.vendorInactive')}</Badge>}
          {attention(tb('tasks.purchaseCount', { count: v.count }))}
          {v.myBatches > 0 && <Badge variant="outline" fontVariantNumeric="tabular-nums">{tb('tasks.purchaseMine', { count: v.myBatches })}</Badge>}
        </>
      ),
    })),
    ...countTask('ordersToBuy', `${paths.vendorOrders}?buyerId=me&status=draft`, d?.vendorOrdersToBuy?.count),
    ...countTask('draftOrders', `${paths.vendorOrders}?status=draft`, d?.draftVendorOrders?.count, d?.draftVendorOrders?.mine),
    ...countTask('problems', paths.receiving, d?.openProblems?.count, d?.openProblems?.mine),
    ...countTask('linesToClose', paths.receiving, d?.linesToClose?.count, d?.linesToClose?.mine),
    ...countTask('deliveriesToMatch', paths.receiving, d?.deliveriesToMatch?.count),
  ];

  return (
    <Card.Root size="sm">
      <Card.Body>
        {rows.length === 0 ? (
          <EmptyState icon={<LuCircleCheckBig />} title={t('home.myTasks.emptyTitle')} description={tb('tasks.empty')} />
        ) : (
          <Stack as="ul" listStyleType="none" gap="2" separator={<StackSeparator />}>
            {rows.map((r) => (
              <HStack as="li" key={r.key} gap="2" wrap="wrap">
                <RouteAnchor to={r.to}>{r.label}</RouteAnchor>
                {r.kind && <Text as="span" textStyle="xs" color="fg.muted">{r.kind}</Text>}
                {r.badges}
                {r.comment && <Text w="full" textStyle="sm" color="fg.muted">{r.comment}</Text>}
              </HStack>
            ))}
          </Stack>
        )}
      </Card.Body>
    </Card.Root>
  );
}
