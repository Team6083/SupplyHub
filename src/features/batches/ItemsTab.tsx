import { Alert, Badge, Button, Card, CloseButton, HStack, Stack, Text } from '@chakra-ui/react';
import { FilterMultiSelect, FilterSelect } from '../../components/FilterSelect';
import { EmptyState, FilterBar, SelectionBar, toaster } from '@team6083/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPackageOpen, LuPlus, LuSearchX } from 'react-icons/lu';
import { useDeleteItem, useItemAction, useReloadItems, useReview, useSetNeededBy } from '../../api/procurementHub/batches';
import { useMeta } from '../../api/procurementHub/meta';
import { useReferenceRates } from '../../api/procurementHub/vendors';
import type { BatchItem as Item } from '../../api/procurementHub/batches';
import type { Batch, Team } from '../../api/procurementHub/types';
import { batchKey, itemKey, reviewKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest } from '../../api/useLoadLatest';
import { isVersionConflict, unlockConflict, useConflictLockedKeys } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ReasonModal } from '../../components/ReasonModal';
import { PRIORITIES, priorityLabel } from '../teams/priority';
import { EstimateSummary, formatEstimate, useEstimateText } from './EstimateSummary';
import { ResubmitDialog } from './ResubmitDialog';
import { ItemFormModal } from './ItemFormModal';
import { ItemsTable } from './ItemsTable';
import { MatchVendorsButton } from './MatchVendorsButton';
import { MoveItemsDialog } from './MoveItemsDialog';
import { NeededByModal } from './NeededByModal';
import { groupKey } from './grouping';
import { countsTowardEstimate } from './filters';
import { itemRowActions, type ItemDialog, type ItemForm } from './itemRowActions';
import { ReviewBar } from './ReviewBar';
import { canAdmin, canAddItem, canMatchVendors, canModifyItem, canMoveItem, canReview, inPurchasing, isMember, showResubmit, type Caller } from './rules';
import { distinct, useItemFilters, withChosen } from './useItemFilters';
import { useItemGrouping } from './useItemGrouping';
import { useQuantitySave, type QuantityFailure } from './useQuantitySave';
import { useVendorMatch } from './useVendorMatch';

interface Props {
  batch: Batch;
  team: Team | undefined;
  caller: Caller;
  items: Item[];
  nameOf: (id: string) => string;
  defaultSubgroupId: string;
}

/** A failed inline save of one row; after a conflict it offers Load latest, which lets the row be edited again. */
function QuantityError({ failure, reload, onClear }: { failure: QuantityFailure; reload: () => Promise<Item[] | undefined>; onClear: (itemId: string) => void }) {
  const { t } = useTranslation('batches');
  const { item, quantity, error } = failure;
  const conflict = isVersionConflict(error);
  const { locked, loading, loadLatest } = useLoadLatest(
    itemKey(item.id),
    // An item that is gone has nothing to load: the alert goes.
    async () => {
      const list = await reload();
      return list && (list.find((i) => i.id === item.id) ?? item);
    },
    () => onClear(item.id),
    () => undefined,
  );
  // Loaded some other way (the item's dialog): this conflict is over.
  const over = conflict && !locked;
  useEffect(() => {
    if (over) onClear(item.id);
  }, [over, item.id, onClear]);
  if (over) return null;
  return (
    <Stack gap="1">
      {conflict && <Text textStyle="sm">{t('item.quantityConflict', { seq: item.seqNo, name: item.name, quantity })}</Text>}
      <ErrorAlert error={error} locked={conflict && locked} loadingLatest={loading} onLoadLatest={() => void loadLatest()} invalidText={t('item.quantityInvalid', { seq: item.seqNo, name: item.name })} />
    </Stack>
  );
}

/** Leaving the tab or the page releases the conflict locks of what it showed: their Load latest goes with it. */
function useReleaseLocksOnLeave(batchId: string, items: Item[]) {
  const shown = useRef(items);
  useEffect(() => {
    shown.current = items;
  }, [items]);
  useEffect(() => () => {
    for (const i of shown.current) unlockConflict(itemKey(i.id));
    unlockConflict(batchKey(batchId));
    unlockConflict(reviewKey(batchId));
  }, [batchId]);
}

export function ItemsTab({ batch, team, caller, items, nameOf, defaultSubgroupId }: Props) {
  const { t } = useTranslation('batches');
  const internal = isMember(caller) || caller.isSystemAdmin;
  const purchasing = inPurchasing(batch);
  const matchable = canMatchVendors(batch, caller, items);

  // Which items are shown, and how.
  const { search, setSearch, others, setOther, status, setStatus, statusOptions, activeCount, clearFilters, visible } = useItemFilters(batch, caller, items);
  const { groupBy, chooseGroup, groupName, grouped, options: groupByOptions } = useItemGrouping(visible, { team, nameOf, purchasing, internal });
  const rates = useReferenceRates().data ?? [];
  const baseCurrency = useMeta().data?.baseCurrency ?? '';

  // Selection.
  const [picked, setPicked] = useState<string[]>([]);
  const selected = visible.filter((i) => picked.includes(i.id));
  const selectedEstimate = useEstimateText(selected, rates);
  const decidable = selected.filter((i) => i.status === 'pending');
  const clearSelection = () => setPicked([]);
  const movable = selected.filter((i) => canMoveItem(i, batch, caller));
  const offerMove = items.some((i) => canMoveItem(i, batch, caller));
  const [moving, setMoving] = useState<Item[] | null>(null);

  // Changes to items.
  const action = useItemAction();
  const remove = useDeleteItem();
  const needed = useSetNeededBy();
  const review = useReview(batch.id);
  const match = useVendorMatch(batch.id);
  const reloadItems = useReloadItems(batch.id);
  const lockedKeys = useConflictLockedKeys();
  useReleaseLocksOnLeave(batch.id, items);
  const { saveQuantity, failures: qtyFailures, clearError: clearQtyError, resubmitOffer, dismissOffer } = useQuantitySave(batch, caller, items);
  const [form, setForm] = useState<ItemForm | null>(null);
  const [dialog, setDialog] = useState<ItemDialog | null>(null);
  // The item of the open dialog, and the dialog's own Load latest, which replaces it.
  const target = dialog && dialog.kind !== 'decide' ? dialog.item : null;
  const itemLatest = useLoadLatest(
    itemKey(target?.id ?? ''),
    async () => {
      const list = await reloadItems();
      return list && { item: list.find((i) => i.id === target?.id) };
    },
    ({ item: latest }) => {
      if (!latest) {
        toaster.info({ title: t('item.gone') });
        return setDialog(null);
      }
      setDialog((d) => (d && d.kind !== 'decide' && d.item.id === latest.id ? { ...d, item: latest } : d));
    },
    () => {
      action.reset();
      remove.reset();
      needed.reset();
    },
  );
  // Reviews lock apart from the items. Load latest keeps the error, so the stale items stay listed, and sends nothing.
  const reviewLatest = useLoadLatest(
    reviewKey(batch.id),
    reloadItems,
    (latest) => setDialog((d) => {
      if (d?.kind !== 'decide') return d;
      const now = d.items.map((i) => latest.find((x) => x.id === i.id) ?? i);
      const pending = now.filter((i) => i.status === 'pending');
      return { ...d, items: pending.length ? pending : now };
    }),
    () => undefined,
  );
  const itemProps = { locked: itemLatest.locked, loadingLatest: itemLatest.loading, onLoadLatest: () => void itemLatest.loadLatest() };
  const reviewProps = { locked: reviewLatest.locked, loadingLatest: reviewLatest.loading, onLoadLatest: reviewLatest.locked ? () => void reviewLatest.loadLatest() : undefined };
  const openDialog = (d: ItemDialog) => {
    if (d.kind === 'delete') remove.reset();
    else if (d.kind === 'needed-by') needed.reset();
    else if (d.kind !== 'decide') action.reset();
    else if (!reviewLatest.locked) review.reset();
    setDialog(d);
  };
  /** Closes the dialog only if it is still the one of this kind; closing releases its conflict lock. */
  const closeDialog = (kind: ItemDialog['kind']) => {
    if (dialog?.kind === 'decide' && kind === 'decide') {
      unlockConflict(reviewKey(batch.id));
      review.reset();
    } else if (target && dialog?.kind === kind) unlockConflict(itemKey(target.id));
    setDialog((d) => (d?.kind === kind ? null : d));
  };
  const dialogItem = (kind: ItemDialog['kind']) => (dialog?.kind === kind && dialog.kind !== 'decide' ? dialog.item : null);
  const resubmitting = dialogItem('resubmit');
  const withdrawing = dialogItem('withdraw');
  const deleting = dialogItem('delete');
  const unbuyable = dialogItem('unpurchasable');
  const externalizing = dialogItem('external');
  const forcing = dialogItem('force-reject');
  const dating = dialogItem('needed-by');
  const deciding = dialog?.kind === 'decide' ? dialog : null;
  const undoing = dialog?.kind === 'undo' ? dialog : null;
  const undoLabel = undoing?.what === 'review' ? t('item.undoReview') : undoing?.what === 'external' ? t('item.externalUndo') : t('item.unpurchasableUndo');

  const approve = (list: Item[], onSuccess?: () => void) =>
    review.mutate({ decisions: list.map((i) => ({ itemId: i.id, decision: 'approve' as const, version: i.version })) }, { onSuccess });
  const decide = (comment: string) => deciding && review.mutate(
    { decisions: deciding.items.map((i) => ({ itemId: i.id, decision: deciding.decision, version: i.version, ...(comment ? { comment } : {}) })) },
    { onSuccess: () => { closeDialog('decide'); if (deciding.fromSelection) clearSelection(); } },
  );
  const rowActions = (it: Item) => itemRowActions(it, { batch, caller, items, t, openDialog, openForm: setForm, approve: (i) => approve([i]), openMove: setMoving });
  const anyActions = items.some((i) => rowActions(i).length > 0);

  // A decision's error: a conflict (with its stale items) or a failed approval; the dialog shows its own.
  const approving = review.variables?.decisions[0]?.decision === 'approve';
  const reviewError = !deciding && (approving || isVersionConflict(review.error)) ? review.error : null;
  const reviewAlert = !deciding && (reviewError || reviewLatest.locked)
    ? <ErrorAlert error={reviewError} items={items} {...reviewProps} />
    : null;
  // Beside the buttons while the selection bar is up, above the table otherwise.
  const barShown = selected.length > 0 && internal && batch.status === 'reviewing';

  return (
    <Stack gap="4">
      <FilterBar
        mb="0"
        // The popover sits beside the button so it does not cover the table; FilterBar keeps it in place while the button's count badge appears.
        positioning={{ placement: 'right-start' }}
        search={{ value: search, onChange: setSearch, placeholder: t('filters.searchItems') }}
        grouping={{ value: groupBy, onChange: chooseGroup, options: groupByOptions }}
        activeCount={activeCount}
        onClear={clearFilters}
        actions={(matchable || canAddItem(batch, caller)) && (
          <HStack gap="2">
            {matchable && <MatchVendorsButton loading={match.pending} disabled={match.locked} onClick={() => match.run(batch.version)} />}
            {canAddItem(batch, caller) && (
              <Button size="sm" onClick={() => setForm({})}>
                <LuPlus />
                {t('item.add')}
              </Button>
            )}
          </HStack>
        )}
      >
        <FilterMultiSelect label={t('item.status')} placeholder={t('filters.all')} value={status} onChange={setStatus} options={statusOptions} />
        <FilterSelect label={t('item.subgroup')} value={others.subgroup} onChange={setOther('subgroup')} allLabel={t('filters.all')} options={withChosen(distinct(items.map((i) => i.subgroupId)), others.subgroup).map((id) => ({ value: id, label: team?.subgroups.find((g) => g.id === id)?.name ?? '—' }))} />
        {internal && (
          <FilterSelect label={t('item.requester')} value={others.requester} onChange={setOther('requester')} allLabel={t('filters.all')} options={withChosen(distinct(items.map((i) => i.requesterId)), others.requester).map((id) => ({ value: id, label: nameOf(id) }))} />
        )}
        <FilterSelect label={t('item.priority')} value={others.priority} onChange={setOther('priority')} allLabel={t('filters.all')} options={PRIORITIES.filter((p) => !team || team.enabledPriorities.includes(Number(p)) || p === others.priority || items.some((i) => String(i.priority) === p)).map((p) => ({ value: p, label: `P${p} - ${priorityLabel(team?.priorityLabels, p, (k) => t(`teams:priority.default.${k}`))}` }))} />
        <FilterSelect label={t('item.vendor')} value={others.vendor} onChange={setOther('vendor')} allLabel={t('filters.all')} options={withChosen(distinct(items.map((i) => i.vendorName)), others.vendor).map((o) => ({ value: o, label: o }))} />
        {/* Without the progress (a purchaser outside the team) nothing is known to be overdue or close. */}
        <FilterSelect label={t('item.neededBy')} value={others.neededBy} onChange={setOther('neededBy')} allLabel={t('filters.all')} options={(items.some((i) => i.fulfillment !== undefined) ? ['overdue', 'soon', 'none'] : ['none']).map((v) => ({ value: v, label: t(`neededBy.${v}`) }))} />
      </FilterBar>

      {internal && batch.status === 'reviewing' && !canReview(batch, caller) && <Text color="fg.muted">{t('review.readOnly')}</Text>}

      {!barShown && reviewAlert}
      <ErrorAlert error={match.conflict} locked={match.locked && !!match.conflict} loadingLatest={match.loading} onLoadLatest={() => void match.loadLatest()} />
      {qtyFailures.map((f) => <QuantityError key={f.item.id} failure={f} reload={reloadItems} onClear={clearQtyError} />)}
      {resubmitOffer && (
        <Alert.Root status="info" alignItems="center">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t('item.quantitySavedReturned', { seq: resubmitOffer.seqNo, name: resubmitOffer.name })}</Alert.Description>
          </Alert.Content>
          <Button size="sm" variant="outline" alignSelf="center" onClick={() => { openDialog({ kind: 'resubmit', item: resubmitOffer }); dismissOffer(); }}>{t('item.resubmit')}</Button>
          <CloseButton size="sm" aria-label={t('common:actions.close')} onClick={dismissOffer} />
        </Alert.Root>
      )}
      <ItemsTable
        canEditQuantity={(it) => canModifyItem(it, batch, caller) && !lockedKeys.has(itemKey(it.id))}
        onQuantityChange={saveQuantity}
        items={grouped}
        groupBy={groupBy ? (i) => groupKey(groupBy, i, purchasing) : undefined}
        groupLabel={groupBy ? (key, rows) => (
          <HStack gap="2" wrap="wrap">
            <Text fontWeight="semibold">{groupName(key)}</Text>
            <Badge variant="subtle">{t('grouping.itemCount', { count: rows.length })}</Badge>
            <Text textStyle="sm" color="fg.muted">{formatEstimate(rows.filter(countsTowardEstimate), rates, baseCurrency)}</Text>
          </HStack>
        ) : undefined}
        allItems={items}
        reviewAsIcon={purchasing}
        team={team}
        nameOf={nameOf}
        showRequester={internal}
        selection={{ selected: picked, onChange: setPicked }}
        rowActions={anyActions ? rowActions : undefined}
        empty={
          <Card.Root size="sm">
            <Card.Body>
              {items.length === 0
                ? <EmptyState icon={<LuPackageOpen />} title={t('item.empty')} />
                : <EmptyState icon={<LuSearchX />} title={t('filters.noMatch')} description={t('filters.noMatchHint')} />}
            </Card.Body>
          </Card.Root>
        }
      />
      {visible.length > 0 && <EstimateSummary items={visible.filter(countsTowardEstimate)} rates={rates} hint={t('totals.excludes')} />}

      <SelectionBar count={selected.length} onClear={clearSelection}>
        <Text textStyle="sm" color="fg.muted" fontVariantNumeric="tabular-nums">{selectedEstimate}</Text>
        {offerMove && (
          <>
            {movable.length < selected.length && (
              <Text textStyle="sm" color="fg.muted">{movable.length ? t('move.partly', { movable: movable.length, total: selected.length }) : t('move.noneMovable')}</Text>
            )}
            <Button size="sm" variant="outline" disabled={movable.length === 0} onClick={() => setMoving(selected)}>{t('move.action')}</Button>
          </>
        )}
        {internal && batch.status === 'reviewing' && (
          <ReviewBar
            batch={batch} caller={caller} selected={decidable} alert={reviewAlert} locked={reviewLatest.locked}
            approving={review.isPending && approving}
            onApprove={(list) => approve(list, clearSelection)}
            onDecide={(decision, list) => openDialog({ kind: 'decide', items: list, decision, fromSelection: true })}
          />
        )}
      </SelectionBar>

      <MoveItemsDialog batch={batch} caller={caller} items={moving} onClose={() => setMoving(null)} onMoved={(ids) => setPicked((p) => p.filter((id) => !ids.includes(id)))} />
      <ItemFormModal purposeOptional={canAdmin(caller)} onSaved={(saved) => clearQtyError(saved.id)} open={form !== null} onClose={() => setForm(null)} batch={batch} team={team} defaultSubgroupId={defaultSubgroupId} item={form?.item} resubmittable={!!form?.item && showResubmit(form.item, batch, caller)} prefill={form?.copyFrom} relatedTo={form?.relatedTo} />
      <ResubmitDialog {...itemProps} item={resubmitting} loading={action.isPending} error={resubmitting ? action.error : null} onClose={() => closeDialog('resubmit')}
        onConfirm={(note) => resubmitting && action.mutate({ item: resubmitting, action: 'resubmit', note }, { onSuccess: () => closeDialog('resubmit') })} />
      <NeededByModal {...itemProps} item={dating} loading={needed.isPending} error={dating ? needed.error : null} onClose={() => closeDialog('needed-by')}
        onConfirm={(neededBy) => dating && needed.mutate({ item: dating, neededBy }, { onSuccess: () => closeDialog('needed-by') })} />
      <ReasonModal
        open={!!withdrawing}
        title={t('item.withdraw')}
        body={t('item.withdrawConfirm', { name: withdrawing?.name })}
        confirmLabel={t('item.withdraw')}
        danger
        loading={action.isPending}
        error={withdrawing ? action.error : null}
        {...itemProps}
        onClose={() => closeDialog('withdraw')}
        onConfirm={() => withdrawing && action.mutate({ item: withdrawing, action: 'withdraw' }, { onSuccess: () => closeDialog('withdraw') })}
      />
      <ReasonModal
        open={!!deciding}
        title={deciding?.decision === 'reject' ? t('review.reject') : t('review.return')}
        body={`${t('review.commentHelp', { count: deciding?.items.length ?? 1 })} ${deciding?.decision === 'reject' ? t('review.rejectNote') : t('review.returnNote')}`}
        reasonLabel={t('review.comment')}
        confirmLabel={deciding?.decision === 'reject' ? t('review.reject') : t('review.return')}
        danger={deciding?.decision === 'reject'}
        loading={review.isPending}
        error={deciding ? review.error : null}
        items={items}
        {...reviewProps}
        onClose={() => closeDialog('decide')}
        onConfirm={decide}
      />
      <ReasonModal
        open={!!deleting}
        title={t('item.delete')}
        body={t('item.deleteConfirm', { name: deleting?.name })}
        confirmLabel={t('item.delete')}
        danger
        loading={remove.isPending}
        error={deleting ? remove.error : null}
        {...itemProps}
        onClose={() => closeDialog('delete')}
        onConfirm={() => deleting && remove.mutate(deleting, { onSuccess: () => closeDialog('delete') })}
      />
      <ReasonModal
        open={!!forcing}
        title={t('review.forceReject')}
        body={`${t('review.forceHelp', { name: forcing?.name })} ${t('review.forceRejectHint')}`}
        reasonLabel={t('review.reason')}
        confirmLabel={t('review.forceReject')}
        danger
        loading={action.isPending}
        error={forcing ? action.error : null}
        {...itemProps}
        onClose={() => closeDialog('force-reject')}
        onConfirm={(reason) => forcing && action.mutate({ item: forcing, action: 'force-reject', reason }, { onSuccess: () => closeDialog('force-reject') })}
      />
      <ReasonModal reasonLabel={t('common:undo.reason')}
        open={!!undoing}
        title={undoLabel}
        body={undoing?.what === 'review' ? t('item.undoReviewHelp', { name: undoing.item.name }) : t(undoing?.what === 'external' ? 'item.externalUndoHelp' : 'item.unpurchasableUndoHelp', { name: undoing?.item.name })}
        confirmLabel={undoLabel}
        loading={action.isPending}
        error={undoing ? action.error : null}
        {...itemProps}
        onClose={() => closeDialog('undo')}
        onConfirm={(reason) => undoing && action.mutate({ item: undoing.item, action: undoing.what === 'review' ? 'review/undo' : `${undoing.what}/undo`, reason }, { onSuccess: () => closeDialog('undo') })}
      />
      <ReasonModal
        open={!!externalizing}
        title={t('item.external')}
        body={t('item.externalHelp', { name: externalizing?.name })}
        reasonLabel={t('item.externalReasonLabel')}
        confirmLabel={t('item.external')}
        loading={action.isPending}
        error={externalizing ? action.error : null}
        {...itemProps}
        onClose={() => closeDialog('external')}
        onConfirm={(reason) => externalizing && action.mutate({ item: externalizing, action: 'external', reason }, { onSuccess: () => closeDialog('external') })}
      />
      <ReasonModal
        open={!!unbuyable}
        title={t('item.unpurchasable')}
        body={t('item.unpurchasableHelp', { name: unbuyable?.name })}
        reasonLabel={t('item.unpurchasableReason')}
        confirmLabel={t('item.unpurchasable')}
        danger
        loading={action.isPending}
        error={unbuyable ? action.error : null}
        {...itemProps}
        onClose={() => closeDialog('unpurchasable')}
        onConfirm={(reason) => unbuyable && action.mutate({ item: unbuyable, action: 'unpurchasable', reason }, { onSuccess: () => closeDialog('unpurchasable') })}
      />
    </Stack>
  );
}
