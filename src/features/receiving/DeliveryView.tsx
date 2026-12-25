import { deliveryLabel } from '../labels';
import { Alert, Badge, Button, Card, HStack, Stack } from '@chakra-ui/react';
import { FactList, TitleBar } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBan, LuListChecks } from 'react-icons/lu';
import { useDelivery, useNoMatch, useReloadDelivery, useVoidDelivery } from '../../api/procurementHub/deliveries';
import { deliveryKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import type { Delivery } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ReasonModal } from '../../components/ReasonModal';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { orderLabel } from '../labels';
import { ChangeOrdersDialog } from './ChangeOrdersDialog';
import { shortDate, shortDay } from '../dates';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { DeliveryLineCard } from './DeliveryLineCard';
import { PageSkeleton } from '../../components/PageStates';
import { LoadError } from '../../auth/PurchasingGate';
import { MatchEditor } from './MatchEditor';
import { VoidedBadge } from './StatusBadges';

/** One delivery (box): its lines, their matches, the no-match marks and voiding (/deliveries/:id). */
export function DeliveryView({ id }: { id: string }) {
  const { t } = useTranslation('receiving');
  const { canReceive: mayWrite } = usePurchasingRoles();
  const q = useDelivery(id);
  const voidIt = useVoidDelivery(id);
  const noMatch = useNoMatch(id);
  // Each dialog keeps the delivery as it was when it opened: its version is what is sent.
  const [matching, setMatching] = useState<{ delivery: Delivery; lineId: string } | null>(null);
  const [confirming, setConfirming] = useState<{ action: 'mark' | 'undo' | 'void'; lineId: string; base: Delivery } | null>(null);
  const [ordering, setOrdering] = useState<Delivery | null>(null);
  const reload = useReloadDelivery(id);
  const { locked, loading, loadLatest } = useLoadLatest(
    deliveryKey(id),
    reload,
    (latest) => setConfirming((c) => c && { ...c, base: latest }),
    () => {
      noMatch.reset();
      voidIt.reset();
    },
  );
  useUnlockOnLeave(deliveryKey(id));

  if (q.isPending) return <PageSkeleton />;
  // A refetch that fails keeps the page and its open dialogs, with what was last read.
  if (!q.data) return <LoadError error={q.error} />;
  const d = q.data;
  const canWrite = mayWrite && !d.voided;
  const open = (action: 'mark' | 'undo' | 'void', lineId = '') => {
    noMatch.reset();
    voidIt.reset();
    setConfirming({ action, lineId, base: d });
  };
  // Closing a dialog releases a conflict lock.
  const close = () => {
    unlockConflict(deliveryKey(id));
    setConfirming(null);
  };
  const mark = (undo: boolean, reason: string) =>
    confirming && noMatch.mutate({ lineId: confirming.lineId, undo, reason, version: confirming.base.version }, { onSuccess: close });
  const latestProps = { locked, loadingLatest: loading, onLoadLatest: () => void loadLatest() };

  return (
    <Stack gap="6">
      <ErrorAlert error={q.error} />
      <Stack gap="4">
        <TitleBar level={1} title={deliveryLabel(d.number)} after={d.voided ? <VoidedBadge /> : undefined} end={canWrite && (
            <HStack wrap="wrap" gap="2">
              <Button size="sm" variant="outline" onClick={() => setOrdering(d)}><LuListChecks />{t('orders.change')}</Button>
              <Button size="sm" variant="outline" colorPalette="red" onClick={() => open('void')}><LuBan />{t('void.action')}</Button>
            </HStack>
          )}
        />
        {d.voided && (
          <Alert.Root status="warning">
            <Alert.Indicator />
            <Alert.Description>{t('void.done', { reason: d.voided.reason })}</Alert.Description>
          </Alert.Root>
        )}
        <Card.Root size="sm">
          <Card.Body>
            <FactList
              items={[
                { label: t('box.receivedAt'), value: shortDay(d.receivedAt) },
                { label: t('box.source'), value: d.source || '—' },
                { label: t('box.note'), value: d.note || '—' },
                { label: t('list.created'), value: shortDate(d.createdAt) },
                {
                  label: t('orders.title'),
                  value: d.vendorOrders.length === 0 ? '—' : (
                    <HStack as="span" wrap="wrap" gap="2">
                      {d.vendorOrders.map((o) => <RouteAnchor key={o.id} to={paths.vendorOrder(o.id)}>{`${orderLabel(o.number)} · ${o.vendorName}`}</RouteAnchor>)}
                    </HStack>
                  ),
                },
              ]}
            />
          </Card.Body>
        </Card.Root>
      </Stack>

      <Stack gap="2">
        <TitleBar level={2} title={t('line.title')} after={<Badge>{d.lines.length}</Badge>} />
        {d.lines.map((l) => (
          <DeliveryLineCard
            key={l.id} line={l} canWrite={canWrite}
            onMatch={() => setMatching({ delivery: d, lineId: l.id })} onNoMatch={() => open('mark', l.id)}
            onUndoNoMatch={() => open('undo', l.id)}
          />
        ))}
      </Stack>

      <MatchEditor target={matching} onClose={() => setMatching(null)} />
      <ChangeOrdersDialog delivery={ordering} onClose={() => { unlockConflict(deliveryKey(id)); setOrdering(null); }} />
      <ReasonModal
        open={confirming?.action === 'mark'} title={t('noMatch.action')} body={t('noMatch.help')} reasonLabel={t('noMatch.reason')} confirmLabel={t('noMatch.action')}
        loading={noMatch.isPending} error={noMatch.error} onClose={close} {...latestProps}
        onConfirm={(reason) => mark(false, reason)}
      />
      <ReasonModal reasonLabel={t('common:undo.reason')}
        open={confirming?.action === 'undo'} title={t('noMatch.undo')} body={t('noMatch.undoHelp')} confirmLabel={t('noMatch.undo')}
        loading={noMatch.isPending} error={noMatch.error} onClose={close} {...latestProps}
        onConfirm={(reason) => mark(true, reason)}
      />
      <ReasonModal reasonLabel={t('common:undo.reason')}
        open={confirming?.action === 'void'} title={t('void.action')} body={t('void.help')} confirmLabel={t('void.action')}
        loading={voidIt.isPending} error={voidIt.error} onClose={close} {...latestProps}
        onConfirm={(reason) => confirming && voidIt.mutate({ reason, version: confirming.base.version }, { onSuccess: close })}
      />
    </Stack>
  );
}
