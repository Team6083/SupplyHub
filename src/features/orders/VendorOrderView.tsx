import { orderLabel } from '../labels';
import { currencyFractionDigits, formatMoney } from '../money';
import { Alert, Badge, Button, Card, CloseButton, HStack, SimpleGrid, Stack, Text } from '@chakra-ui/react';
import { FactList, StatusPage, TitleBar } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBan, LuCircleCheck, LuPlus, LuShieldX, LuShoppingCart, LuUndo2 } from 'react-icons/lu';
import { useDeliveriesOfOrder } from '../../api/procurementHub/deliveries';
import { useMe } from '../../api/procurementHub/me';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { RouteAnchor, RouteButton } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { deliveryLabel } from '../labels';
import { useBaseCurrency, useMeta } from '../../api/procurementHub/meta';
import { useTeams } from '../../api/procurementHub/teams';
import type { VendorOrderLine } from '../../api/procurementHub/types';
import { useDeleteLine, useOrderAction, useReopenLine, useVendorOrder, type OrderAction, useSplitsReset } from '../../api/procurementHub/vendorOrders';
import { useVendors } from '../../api/procurementHub/vendors';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ReasonModal } from '../../components/ReasonModal';
import { shortDate, shortDay } from '../dates';
import { personName } from '../people';
import { AddItemsModal } from './AddItemsModal';
import { Breakdown } from './Breakdown';
import { CostEntriesTable } from './CostEntriesTable';
import { CloseLineModal } from './CloseLineModal';
import { DetailsForm } from './DetailsForm';
import { LineFormModal } from './LineFormModal';
import { LinesTable } from './LinesTable';
import { linksBatch, orderRights } from './orderRights';
import { OrderProgressBadges, OrderStatusBadge, ProvisionalTip } from './StatusBadges';
import { OrderTimeline } from './OrderTimeline';
import { releaseOrderLock, useOnUnlock, useOrderLock } from './useOrderLock';
import { useUnlockOnLeave } from '../../api/useLoadLatest';
import { orderKey } from '../../api/procurementHub/recordKeys';
import { PageSkeleton } from '../../components/PageStates';
import { isNotFound } from '../../pages/NotFound';
import { LoadError } from '../../auth/PurchasingGate';
import { priceUnsaved, usePriceSaves } from './usePriceSaves';

/**
 * One vendor order: lines and unit prices, the calculation with its invariant check and the
 * timeline. Used as a page and inside the purchasing page's dialog (the single-team flow stays on one screen).
 * What can be changed follows `orderRights`; buying rights taken away while it is open are said so.
 */
export function VendorOrderView({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const { t, i18n } = useTranslation('purchasing');
  const { me } = useMe();
  const meta = useMeta().data;
  const baseCurrency = useBaseCurrency();
  const teams = useTeams().data ?? [];
  const vendors = useVendors(true).data ?? [];
  const q = useVendorOrder(id);
  // Nothing is shown while unknown, on failure or when there is none.
  const deliveries = useDeliveriesOfOrder(id, usePurchasingRoles().canSeeReceiving).data ?? [];
  const action = useOrderAction(id);
  const del = useDeleteLine(id);
  const reopen = useReopenLine(id);
  const [lineForm, setLineForm] = useState<VendorOrderLine | 'new' | null>(null);
  const [addingItems, setAddingItems] = useState(false);
  // What the dialogs act on, each with the order version the user saw when asking (Load latest replaces it).
  const [closing, setClosing] = useState<{ line: VendorOrderLine; version: number } | null>(null);
  const [reopening, setReopening] = useState<{ line: VendorOrderLine; version: number } | null>(null);
  const [removing, setRemoving] = useState<{ line: VendorOrderLine; version: number } | null>(null);
  const { splitsReset, dismiss } = useSplitsReset(id);
  const [detailsDirty, setDetailsDirty] = useState(false);
  const prices = usePriceSaves(id);
  const [undo, setUndo] = useState<{ action: Exclude<OrderAction, 'place'>; version: number } | null>(null);
  const lock = useOrderLock(id, (latest) => {
    const update = (cur: { line: VendorOrderLine; version: number } | null) => cur && { line: latest.lines.find((l) => l.id === cur.line.id) ?? cur.line, version: latest.version };
    setReopening(update);
    setRemoving(update);
    setUndo((cur) => cur && { ...cur, version: latest.version });
  }, () => {
    action.reset();
    del.reset();
    reopen.reset();
  });
  useUnlockOnLeave(orderKey(id));
  // A rejected Place has no dialog whose closing would clear it.
  useOnUnlock(lock.locked, action.reset);
  const { canManage, canBuy } = orderRights(q.data, me);
  // Set during render: whether this view has offered buying to someone who is not a purchaser.
  const [boughtHere, setBoughtHere] = useState(false);
  if (canBuy && !canManage && !boughtHere) setBoughtHere(true);
  const lost = boughtHere && !canBuy;

  if (q.isPending) return <PageSkeleton />;
  // A failed refetch keeps the page, and with it what is being typed: only a first load has nothing to show.
  if (!q.data) return <LoadError error={q.error} />;
  // A refetch that finds nothing: what is on screen is no longer the user's to see, or is gone.
  if (isNotFound(q.error)) {
    return (
      <StatusPage
        icon={<LuShieldX />} title={t('access.goneTitle')} description={t('access.goneBody')}
        actions={<RouteButton size="sm" to={paths.vendorOrders} variant="outline">{t('list.title')}</RouteButton>}
      />
    );
  }
  const order = q.data;
  const baseDigits = currencyFractionDigits(baseCurrency) ?? 2;
  const teamName = (tid: string) => teams.find((x) => x.id === tid)?.name ?? t('common:unknownTeam');
  const draft = order.status === 'draft';
  const vendor = order.vendorName;
  const close = () => { releaseOrderLock(id, action.error); setUndo(null); action.reset(); };
  // Inside the purchasing page's dialog the dialog title is the heading, so the sections step down a level.
  const h = embedded ? 'h3' : 'h2';
  const placeBlocked = priceUnsaved(order, prices.edits) ? t('actions.placeBlockedPrice') : detailsDirty ? t('actions.placeBlockedDetails') : null;
  const place = () => {
    if (prices.unsavedNow(order)) return;
    action.reset();
    action.mutate({ action: 'place', version: order.version });
  };

  const header = (
    <>
      <OrderStatusBadge status={order.status} />
      <OrderProgressBadges order={order} />
      {order.totals.provisional && <ProvisionalTip />}
    </>
  );
  const actions = (canManage || (canBuy && draft)) && (
    <HStack wrap="wrap" gap="2">
      {draft && canBuy && (
        <Button size="sm" loading={action.isPending && action.variables?.action === 'place'} disabled={lock.locked || !!placeBlocked} onClick={place}>
          <LuCircleCheck />{t('actions.place')}
        </Button>
      )}
      {draft && canManage && <Button size="sm" variant="outline" colorPalette="red" onClick={() => { action.reset(); setUndo({ action: 'cancel', version: order.version }); }}><LuBan />{t('actions.cancel')}</Button>}
      {order.status === 'placed' && canManage && <Button size="sm" variant="outline" onClick={() => { action.reset(); setUndo({ action: 'unplace', version: order.version }); }}><LuUndo2 />{t('actions.unplace')}</Button>}
      {order.status === 'cancelled' && canManage && <Button size="sm" variant="outline" onClick={() => { action.reset(); setUndo({ action: 'uncancel', version: order.version }); }}><LuUndo2 />{t('actions.uncancel')}</Button>}
    </HStack>
  );

  return (
    <Stack gap="6">
      {q.error && <ErrorAlert error={q.error} />}
      <Stack gap="4">
        {embedded ? (
          <TitleBar level={3} title={orderLabel(order.number)} description={vendor} after={<HStack gap="2">{header}</HStack>} end={actions} />
        ) : (
          <TitleBar level={1} title={`${orderLabel(order.number)} · ${vendor}`} after={<HStack gap="2">{header}</HStack>} end={actions} />
        )}
        {lost && (
          <Alert.Root status="warning" role="alert">
            <Alert.Indicator />
            <Alert.Description>{t('access.buyerLost')}</Alert.Description>
          </Alert.Root>
        )}
        {order.restricted && (
          <Alert.Root status="info">
            <Alert.Indicator />
            <Alert.Description>{t('restricted')}</Alert.Description>
          </Alert.Root>
        )}
        {order.status === 'cancelled' && order.cancellation && (
          <Alert.Root status="neutral">
            <Alert.Indicator />
            <Alert.Description>{t('cancelledReason', { reason: order.cancellation.reason })}</Alert.Description>
          </Alert.Root>
        )}
        {canBuy && draft && placeBlocked && <Text textStyle="sm" color="fg.muted" textAlign="end">{placeBlocked}</Text>}
        {splitsReset && (
          <Alert.Root status="warning">
            <Alert.Indicator />
            <Alert.Description>{t('costs.allocationsReset')}</Alert.Description>
            <CloseButton size="sm" aria-label={t('common:actions.close')} onClick={dismiss} />
          </Alert.Root>
        )}
        {/* Whatever on the page hit the conflict, the actions above are blocked by it. */}
        <ErrorAlert error={undo || lost ? null : action.error} {...lock} />
        <Card.Root size="sm">
          <Card.Body>
            <FactList
              minChildWidth={{ base: '9rem', md: '10rem' }}
              items={[
                { label: t('details.currency'), value: order.currency },
                { label: t('details.owners'), value: order.owners.map((o) => personName(o)).join(', ') || '—' },
                { label: t('details.buyers'), value: order.buyers.map((b) => personName(b)).join(', ') || '—' },
                { label: t('details.externalNo'), value: order.externalOrderNo || '—' },
                { label: t('details.placedAt'), value: shortDate(order.placedAt) },
                { label: t('details.delivery'), value: shortDay(order.expectedDeliveryDate) },
                ...(deliveries.length === 0 ? [] : [{
                  label: t('details.deliveries'),
                  value: (
                    <HStack as="span" wrap="wrap" gap="2">
                      {deliveries.map((d) => <RouteAnchor key={d.id} to={paths.delivery(d.id)}>{deliveryLabel(d.number)}</RouteAnchor>)}
                    </HStack>
                  ),
                }]),
                ...(order.restricted ? [] : [{ label: t('details.charged', { currency: baseCurrency }), value: formatMoney(order.chargedAmountBase, baseCurrency, i18n.language) }]),
              ]}
            />
          </Card.Body>
        </Card.Root>
      </Stack>

      <Stack gap="2">
        <TitleBar level={h === 'h3' ? 4 : 2} title={t('line.title')} after={<Badge>{order.lines.length}</Badge>} end={canManage && draft && (
          <HStack wrap="wrap" justify="flex-end" gap="2">
            <Button size="sm" variant="outline" onClick={() => setAddingItems(true)}><LuShoppingCart />{t('addItems.title')}</Button>
            <Button size="sm" variant="outline" onClick={() => setLineForm('new')}><LuPlus />{t('line.add')}</Button>
          </HStack>
        )} />
        <LinesTable
          order={order} baseCurrency={baseCurrency} teamName={teamName} canManage={canManage} canBuy={canBuy} prices={prices}
          linksBatch={(teamId) => linksBatch(order, me, teamId)}
          onEdit={setLineForm} onRemove={(l) => { del.reset(); setRemoving({ line: l, version: order.version }); }} onClose={(l) => setClosing({ line: l, version: order.version })} onReopen={(l) => { reopen.reset(); setReopening({ line: l, version: order.version }); }}
        />
      </Stack>

      {canBuy && (
        <CostEntriesTable order={order} baseCurrency={baseCurrency} baseDigits={baseDigits} teamName={teamName} canWrite={order.status !== 'cancelled'} buyerOnly={!canManage} headingAs={h} />
      )}

      {/* The calculation beside the form that changes it; wide screens only, the dialog stays one column. */}
      <SimpleGrid columns={{ base: 1, lg: embedded ? 1 : 2 }} gap="6" alignItems="start">
        <Breakdown order={order} baseCurrency={baseCurrency} headingAs={h} />
        {canBuy && order.status !== 'cancelled' && (
          <DetailsForm
            order={order} vendors={vendors} supported={meta?.supportedCurrencies ?? [order.currency]} baseDigits={baseDigits} headingAs={h} onDirtyChange={setDetailsDirty}
            buyerOnly={!canManage} inDialog={embedded}
          />
        )}
      </SimpleGrid>

      <Stack gap="2">
        <TitleBar level={h === 'h3' ? 4 : 2} title={t('timeline.title')} />
        <OrderTimeline order={order} teams={teams} vendors={vendors} />
      </Stack>

      <LineFormModal order={order} teams={teams} line={lineForm && lineForm !== 'new' ? lineForm : null} open={lineForm !== null} onClose={() => setLineForm(null)} />
      <AddItemsModal order={order} open={addingItems} onClose={() => setAddingItems(false)} />
      <CloseLineModal orderId={order.id} version={closing?.version ?? order.version} line={closing?.line ?? null} baseDigits={baseDigits} onClose={() => setClosing(null)} />
      <ReasonModal reasonLabel={t('common:undo.reason')}
        open={!!reopening} title={t('close.reopen')} body={t('close.reopenHelp')} confirmLabel={t('close.reopen')}
        loading={reopen.isPending} error={reopen.error} onClose={() => { releaseOrderLock(id, reopen.error); setReopening(null); }} {...lock}
        onConfirm={(reason) => reopening && reopen.mutate({ ...reopening, reason }, { onSuccess: () => setReopening(null) })}
      />
      <ReasonModal
        open={!!removing} danger title={t('line.remove')} body={removing && t('line.removeHelp', { name: removing.line.name })} confirmLabel={t('line.remove')}
        loading={del.isPending} error={del.error} onClose={() => { releaseOrderLock(id, del.error); setRemoving(null); }} {...lock}
        onConfirm={() => removing && del.mutate(removing, { onSuccess: () => setRemoving(null) })}
      />
      <ReasonModal reasonLabel={t('common:undo.reason')}
        open={!!undo} title={t(`actions.${undo?.action ?? 'unplace'}`)} body={t(`actions.${undo?.action ?? 'unplace'}Help`)} confirmLabel={t(`actions.${undo?.action ?? 'unplace'}`)}
        loading={action.isPending} error={action.error} onClose={close} {...lock}
        onConfirm={(reason) => undo && action.mutate({ ...undo, reason }, { onSuccess: close })}
      />
    </Stack>
  );
}
