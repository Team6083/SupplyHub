import { Alert, Button, Dialog, Input, List, Skeleton, Stack, Switch, Text, Textarea } from '@chakra-ui/react';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useMoveItems, useReloadItems, useTeamBatches, type BatchItem as Item } from '../../api/procurementHub/batches';
import { moveKey } from '../../api/procurementHub/recordKeys';
import type { Batch } from '../../api/procurementHub/types';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { SelectField } from '../../components/ui/select';
import { paths } from '../../paths';
import { canAdmin, canMoveToNewBatch, isMember, moveRefusal, moveTargetStatuses, moveTargets, type Caller } from './rules';

const NEW = 'new';
const SHOWN_ITEMS = 5;

interface Props {
  batch: Batch;
  caller: Caller;
  /** The chosen items, movable or not, as the dialog is opened with them; null closes it. */
  items: Item[] | null;
  onClose: () => void;
  /** The ids of the items that left the batch. */
  onMoved: (ids: string[]) => void;
}

function Inner({ batch, caller, items, onClose, onMoved }: Props & { items: Item[] }) {
  const { t } = useTranslation('batches');
  const navigate = useNavigate();
  // The items with the versions the user is working from; only Load latest replaces them.
  const [chosen, setChosen] = useState(items);
  const [gone, setGone] = useState<string[]>([]);
  const [choice, setChoice] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [proposeInstead, setProposeInstead] = useState(false);

  const refusal = (i: Item) => (gone.includes(i.id) ? 'gone' : moveRefusal(i, batch, caller));
  const movable = chosen.filter((i) => !refusal(i));
  const staying = chosen.filter((i) => refusal(i));

  const list = useTeamBatches(batch.teamId, moveTargetStatuses(caller));
  const targets = moveTargets(list.data ?? [], batch, caller, movable);
  const canCreate = canMoveToNewBatch(caller);
  const onlyNew = !!list.data && targets.length === 0 && canCreate;
  // A choice that stopped being possible is not replaced by another one behind the user's back.
  const picked = onlyNew ? NEW : (choice === NEW && canCreate) || targets.some((b) => b.id === choice) ? choice : '';
  const allOwn = movable.every((i) => i.requesterId === caller.userId);
  const draftsLeftOut = !allOwn && (list.data ?? []).some((b) => b.status === 'proposal_draft' && b.createdBy === caller.userId && b.id !== batch.id);
  // Only an admin who is also a member chooses; nobody else sees a proposal draft, so others' items cannot go to one.
  const mayPropose = canAdmin(caller) && isMember(caller) && allOwn;
  const propose = !canAdmin(caller) || (mayPropose && proposeInstead);

  const move = useMoveItems(batch.id);
  useUnlockOnLeave(moveKey(batch.id));
  const reloadItems = useReloadItems(batch.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    moveKey(batch.id),
    reloadItems,
    (latest) => {
      setGone(chosen.filter((i) => !latest.some((x) => x.id === i.id)).map((i) => i.id));
      setChosen(chosen.map((i) => latest.find((x) => x.id === i.id) ?? i));
    },
    move.reset,
  );

  const ready = movable.length > 0 && picked !== '' && (picked !== NEW || title.trim() !== '');
  const submit = () => {
    if (!ready || locked || move.isPending) return;
    move.mutate(
      {
        items: movable.map((i) => ({ itemId: i.id, version: i.version })),
        ...(picked === NEW ? { newBatch: { title: title.trim(), description, propose } } : { targetBatchId: picked }),
      },
      {
        onSuccess: ({ batch: to, items: moved }) => {
          onMoved(moved.map((i) => i.id));
          onClose();
          toaster.success({
            title: t('move.done', { count: moved.length }),
            description: to.number === null ? to.title : `#${to.number} ${to.title}`,
            action: { label: t('move.view'), onClick: () => void navigate(paths.batch(to.id)) },
          });
        },
      },
    );
  };
  const label = (i: Item) => `#${i.seqNo} ${i.name}`;

  return (
    <>
      <Dialog.Body>
        <form id="move-items-form" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
          <Stack gap="3">
            {movable.length > 0 && (
              <Stack gap="1">
                <Text>{t('move.items', { count: movable.length })}</Text>
                <List.Root textStyle="sm" ps="4">
                  {movable.slice(0, SHOWN_ITEMS).map((i) => <List.Item key={i.id} overflowWrap="anywhere">{label(i)}</List.Item>)}
                </List.Root>
                {movable.length > SHOWN_ITEMS && <Text textStyle="sm" color="fg.muted">{t('move.more', { count: movable.length - SHOWN_ITEMS })}</Text>}
              </Stack>
            )}
            {staying.length > 0 && (
              <Alert.Root status="warning">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Description>{t('move.staying')}</Alert.Description>
                  <List.Root textStyle="sm" mt="1" ps="4">
                    {staying.map((i) => <List.Item key={i.id} overflowWrap="anywhere">{`${label(i)} — ${t(`move.refusal.${refusal(i)!}`)}`}</List.Item>)}
                  </List.Root>
                </Alert.Content>
              </Alert.Root>
            )}
            <Text textStyle="sm" color="fg.muted">{t('move.effect')}</Text>
            {list.isPending && <Skeleton h="10" />}
            {list.error && <ErrorAlert error={list.error} />}
            {onlyNew && <Text>{t('move.noTarget')}</Text>}
            {!onlyNew && !list.isPending && (targets.length > 0 || canCreate) && (
              <SelectField
                label={t('move.target')} placeholder={t('move.choose')} value={picked} onChange={setChoice}
                helperText={draftsLeftOut ? t('move.draftsLeftOut') : undefined}
                options={[
                  ...targets.map((b) => ({ value: b.id, label: `${b.number === null ? '' : `#${b.number} `}${b.title} (${t(`status.${b.status}`)})` })),
                  ...(canCreate ? [{ value: NEW, label: t('move.newBatch') }] : []),
                ]}
              />
            )}
            {!!list.data && targets.length === 0 && !canCreate && <Text>{t('move.nowhere')}</Text>}
            {picked === NEW && (
              <>
                <FormField label={t('create.title')} required>
                  <Input maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
                </FormField>
                <FormField label={t('create.description')}>
                  <Textarea autoresize rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
                </FormField>
                {mayPropose && (
                  <Switch.Root size="sm" checked={proposeInstead} onCheckedChange={(e) => setProposeInstead(e.checked)}>
                    <Switch.HiddenInput />
                    <Switch.Control />
                    <Switch.Label>{t('create.proposeInstead')}</Switch.Label>
                  </Switch.Root>
                )}
                <Text textStyle="sm" color="fg.muted">{t(propose ? 'move.newProposalDraft' : 'move.newDraft')}</Text>
              </>
            )}
            <ErrorAlert error={move.error} items={chosen} staleText={t('move.stale')} locked={locked} loadingLatest={loading} onLoadLatest={() => void loadLatest()} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="move-items-form" loading={move.isPending} disabled={!ready || locked}>
          {t('move.submit', { count: movable.length })}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Moves the chosen items to another batch of the team, or to a new one. */
export function MoveItemsDialog(props: Props) {
  const { t } = useTranslation('batches');
  return (
    <AppDialog open={!!props.items} onClose={props.onClose} title={t('move.action')}>
      {props.items && <Inner {...props} items={props.items} />}
    </AppDialog>
  );
}
