import { Box, Button, Checkbox, Dialog, HStack, IconButton, Menu, Portal, Stack, Text } from '@chakra-ui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuEllipsis } from 'react-icons/lu';
import { useReloadBatch, useTransition } from '../../api/procurementHub/batches';
import { useReferenceRates } from '../../api/procurementHub/vendors';
import { batchKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import type { BatchItem as Item } from '../../api/procurementHub/batches';
import type { Batch, BatchAction } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ReasonModal } from '../../components/ReasonModal';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { Tooltip } from '@team6083/ui';
import { availableActions, type Caller } from './rules';
import { toLocalInput } from './datetime';
import { DeadlineModal } from './DeadlineModal';
import { EstimateSummary } from './EstimateSummary';

const NEEDS_REASON: BatchAction[] = ['cancel', 'reject_proposal'];
const UNDO: BatchAction[] = ['uncancel', 'restore_proposal', 'unconfirm_review'];
/** Which action is the batch header's one solid button, in order of preference. */
const PRIMARY: BatchAction[] = ['confirm_review', 'open', 'close', 'reopen'];
const DANGER: BatchAction[] = ['cancel', 'reject_proposal', 'withdraw_proposal'];

/** Role-aware lifecycle buttons with reason / deadline dialogs where the backend requires them. */
export function BatchActions({ batch, caller, pendingItems, undecidedItems, items, leading }: {
  batch: Batch;
  caller: Caller;
  pendingItems: number | undefined;
  undecidedItems?: number;
  /** The batch's items, for the review confirmation's summary. */
  items?: Item[];
  /** An action that is not a transition (editing the batch): a button next to these on a wide screen, an item of the menu on a phone. */
  leading?: { label: ReactNode; icon: ReactNode; onSelect: () => void };
}) {
  const { t } = useTranslation('batches');
  const rates = useReferenceRates().data ?? [];
  // The open dialog and the batch it works from: the one on screen when it opened, then what Load latest brought.
  const [dialog, setDialog] = useState<{ action: BatchAction; base: Batch } | null>(null);
  const active = dialog?.action ?? null;
  const base = dialog?.base ?? batch;
  const [outside, setOutside] = useState(false);
  const transition = useTransition(batch.id);
  const reload = useReloadBatch(batch.id);
  const { locked, loading, loadLatest } = useLoadLatest(batchKey(batch.id), reload, (latest) => setDialog((d) => d && { ...d, base: latest }), transition.reset);
  useUnlockOnLeave(batchKey(batch.id));
  const open = (action: BatchAction) => { transition.reset(); setDialog({ action, base: batch }); };
  const latestProps = { locked, loadingLatest: loading, onLoadLatest: () => void loadLatest() };
  const actions = availableActions(batch, caller, pendingItems, undecidedItems);
  // An open dialog stays (with its input) when a refetch leaves no action to offer.
  if (actions.length === 0 && !leading && !dialog) return null;
  // Closing the dialog releases a conflict lock.
  const close = () => { unlockConflict(batchKey(batch.id)); setDialog(null); setOutside(false); transition.reset(); };
  // Opening does not take a deadline that has passed: a new one is asked for.
  const openPassed = active === 'open' && !!base.deadline && new Date(base.deadline) <= new Date();
  const run = (body: { reason?: string; deadline?: string; purchaseOutside?: boolean }) => {
    if (!active) return;
    const changed = active === 'open' && !!base.deadline && !!body.deadline
      && toLocalInput(body.deadline) !== toLocalInput(base.deadline) && new Date(body.deadline) > new Date();
    const onDeadlineSaved = changed ? (saved: Batch) => setDialog((d) => d && { ...d, base: saved }) : undefined;
    transition.mutate({ action: active, ...body, version: base.version, onDeadlineSaved }, { onSuccess: close });
  };
  // Undoing a cancellation of a collecting batch needs a new deadline when the old one has passed.
  const uncancelNeedsDeadline = active === 'uncancel' && base.statusBeforeCancel === 'collecting' && (!base.deadline || new Date(base.deadline) <= new Date());
  const needsDeadline = active === 'open' || active === 'reopen' || uncancelNeedsDeadline;
  const primary = (a: BatchAction) => a === 'confirm_review';
  // One solid button per header: the step that moves the batch on; the rest are outline (danger ones stay red).
  const solid = PRIMARY.find((p) => actions.some((a) => a.action === p));
  // Why an action cannot run yet, in text a phone can read too (a tooltip needs hover).
  const reasons = [...new Set(actions.flatMap((a) => (a.disabled ? [a.disabled] : [])))];

  return (
    <>
      <Stack gap="1" align="flex-end">
        {/* A phone has no room for a row of buttons: one menu holds them all. */}
        <Menu.Root positioning={{ placement: 'bottom-end' }}>
          <Menu.Trigger asChild>
            <IconButton hideFrom="md" size="sm" variant="ghost" aria-label={t('actions.menu')}><LuEllipsis /></IconButton>
          </Menu.Trigger>
          <Portal>
            <Menu.Positioner>
              <Menu.Content>
                {leading && <Menu.Item value="leading" onSelect={leading.onSelect}>{leading.icon}{leading.label}</Menu.Item>}
                {actions.map(({ action, disabled }) => (
                  <Menu.Item
                    key={action} value={action} disabled={!!disabled}
                    color={DANGER.includes(action) ? 'fg.error' : undefined}
                    onSelect={() => open(action)}
                  >
                    {t(`actions.${action}`)}
                  </Menu.Item>
                ))}
              </Menu.Content>
            </Menu.Positioner>
          </Portal>
        </Menu.Root>
        <HStack gap="2" wrap="wrap" hideBelow="md">
          {actions.map(({ action, disabled }) => (
            <Tooltip key={action} content={disabled ? t(`actions.disabled.${disabled}`) : ''} disabled={!disabled}>
              <Box as="span" display="inline-block" tabIndex={disabled ? 0 : undefined}>
                <Button
                  size="sm"
                  variant={DANGER.includes(action) ? 'subtle' : action === solid ? 'solid' : 'outline'}
                  colorPalette={DANGER.includes(action) ? 'red' : undefined}
                  disabled={!!disabled}
                  onClick={() => open(action)}
                >
                  {t(`actions.${action}`)}
                </Button>
              </Box>
            </Tooltip>
          ))}
        </HStack>
        {reasons.map((r) => <Text key={r} textStyle="sm" color="fg.muted">{t(`actions.disabled.${r}`)}</Text>)}
      </Stack>
      {active && needsDeadline && (
        <DeadlineModal
          open
          title={t(`actions.${active}`)}
          required={active !== 'open' || !base.deadline || openPassed}
          initial={openPassed ? null : base.deadline}
          revision={base.version}
          {...latestProps}
          reasonLabel={active === 'uncancel' ? t('common:undo.reason') : undefined}
          loading={transition.isPending}
          error={transition.error}
          onClose={close}
          onConfirm={(deadline, reason) => run({ deadline, ...(reason ? { reason } : {}) })}
        />
      )}
      {active === 'confirm_review' && (
        <AppDialog open onClose={close} title={t('actions.confirm_review')} size="sm">
          <Dialog.Body>
            <Stack gap="3">
              <Text>{t('actions.confirm.confirm_review')}</Text>
              {items && <ReviewSummary items={items} rates={rates} />}
              <Checkbox.Root size="sm" checked={outside} onCheckedChange={(e) => setOutside(e.checked === true)}>
                <Checkbox.HiddenInput />
                <Checkbox.Control />
                <Checkbox.Label>{t('actions.purchaseOutside')}</Checkbox.Label>
              </Checkbox.Root>
              <ErrorAlert error={transition.error} {...latestProps} />
            </Stack>
          </Dialog.Body>
          <DialogFooter>
            <Button size="sm" loading={transition.isPending} disabled={locked} onClick={() => run({ purchaseOutside: outside })}>{t('actions.confirm_review')}</Button>
          </DialogFooter>
        </AppDialog>
      )}
      {active && UNDO.includes(active) && !needsDeadline && (
        <ReasonModal reasonLabel={t('common:undo.reason')}
          open
          title={t(`actions.${active}`)}
          body={t(`actions.confirm.${active}`)}
          confirmLabel={t(`actions.${active}`)}
          loading={transition.isPending}
          error={transition.error}
          {...latestProps}
          onClose={close}
          onConfirm={(reason) => run({ reason })}
        />
      )}
      {active && !needsDeadline && !UNDO.includes(active) && !primary(active) && (
        <ReasonModal
          open
          title={t(`actions.${active}`)}
          body={t(`actions.confirm.${active}`)}
          confirmLabel={t(`actions.${active}`)}
          danger={DANGER.includes(active)}
          reasonLabel={NEEDS_REASON.includes(active) ? t('actions.reason') : undefined}
          loading={transition.isPending}
          error={transition.error}
          {...latestProps}
          onClose={close}
          onConfirm={(reason) => run(reason ? { reason } : {})}
        />
      )}
    </>
  );
}

/** What the review confirmation locks in: how many items were approved and rejected, and the estimate of the approved ones. */
function ReviewSummary({ items, rates }: { items: Item[]; rates: Parameters<typeof EstimateSummary>[0]['rates'] }) {
  const { t } = useTranslation('batches');
  const approved = items.filter((i) => i.status === 'approved');
  const rejected = items.filter((i) => i.status === 'rejected').length;
  // Approved items per vendor, the largest first.
  const perVendor = new Map<string, number>();
  for (const i of approved) perVendor.set(i.vendorName || t('actions.summaryNoVendor'), (perVendor.get(i.vendorName || t('actions.summaryNoVendor')) ?? 0) + 1);
  const vendors = [...perVendor].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return (
    <Stack gap="2" borderWidth="1px" borderRadius="md" p="3">
      <Text fontWeight="medium">{t('actions.summary', { approved: approved.length, rejected })}</Text>
      {vendors.length > 0 && (
        <Text textStyle="sm" color="fg.muted" overflowWrap="anywhere">
          {t('actions.summaryVendors', { vendors: vendors.map(([name, n]) => `${name} (${n})`).join(', ') })}
        </Text>
      )}
      {approved.length > 0 && <EstimateSummary items={approved} rates={rates} />}
    </Stack>
  );
}
