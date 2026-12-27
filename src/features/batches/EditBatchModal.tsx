import { Box, Button, Checkbox, CheckboxGroup, Dialog, Fieldset, Input, Stack, Text, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { usePatchBatch, useReloadBatch, useSetAssignments } from '../../api/procurementHub/batches';
import { useRoleHolders } from '../../api/procurementHub/members';
import { batchKey } from '../../api/procurementHub/recordKeys';
import type { Batch, PatchBatchRequest, TeamMember } from '../../api/procurementHub/types';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { requiredText, useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { personName } from '../people';
import { deadlineChange, fromLocalInput, toLocalInput } from './datetime';

const editSchema = z.object({
  title: requiredText(200),
  description: z.string(),
  deadline: z.string().refine((v) => fromLocalInput(v) !== undefined, 'common:validation.invalid'),
  visibility: z.enum(['inherit', 'public', 'members']),
  approvers: z.array(z.string()),
  purchasers: z.array(z.string()),
});
type EditForm = z.infer<typeof editSchema>;

const toForm = (b: Batch): EditForm => ({
  title: b.title, description: b.description, deadline: toLocalInput(b.deadline), visibility: b.visibilityOverride || 'inherit',
  approvers: b.assignments.approvers, purchasers: b.assignments.purchasers,
});

function sameIds(a: string[], b: string[]) {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

/** Only what differs from the batch the form was filled from. */
function patchBody(b: Batch, v: EditForm): PatchBatchRequest {
  const body: PatchBatchRequest = {};
  if (v.title.trim() !== b.title) body.title = v.title.trim();
  if (v.description !== b.description) body.description = v.description;
  const deadline = deadlineChange(b.deadline, v.deadline);
  if (deadline !== undefined) body.deadline = deadline;
  const override = v.visibility === 'inherit' ? null : v.visibility;
  if ((override ?? '') !== (b.visibilityOverride ?? '')) body.visibilityOverride = override;
  return body;
}

interface Team {
  members: TeamMember[];
  membersLoaded: boolean;
  nameOf: (userId: string) => string;
}

function Inner({ batch, members, membersLoaded, nameOf, onClose }: Team & { batch: Batch; onClose: () => void }) {
  const { t } = useTranslation('batches');
  const patch = usePatchBatch(batch.id);
  const assign = useSetAssignments(batch.id);
  const purchasers = useRoleHolders('purchaser');
  // The data the form was filled from: what is compared, and whose version is sent.
  const [base, setBase] = useState(batch);
  const form = useForm({ resolver: zodResolver(editSchema), defaultValues: toForm(batch) });
  const reload = useReloadBatch(batch.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    batchKey(batch.id),
    reload,
    (latest) => {
      setBase(latest);
      form.reset(toForm(latest));
    },
    () => {
      patch.reset();
      assign.reset();
    },
  );
  const fieldError = useFieldError();
  const err = form.formState.errors;
  // Assigned people who can no longer be chosen are listed too: the server refuses them until they are unticked.
  const withAssigned = (offered: { value: string; label: string }[], assigned: string[], loaded: boolean) => [
    ...offered,
    ...(loaded ? assigned.filter((id) => !offered.some((o) => o.value === id)) : [])
      .map((id) => ({ value: id, label: t('assignments.notEligible', { name: nameOf(id) }) })),
  ];
  const options = withAssigned(members.map((m) => ({ value: m.userId, label: personName(m) })), base.assignments.approvers, membersLoaded);
  const purchaserOptions = withAssigned((purchasers.data ?? []).map((u) => ({ value: u.id, label: personName(u) })), base.assignments.purchasers, !!purchasers.data);
  const error = patch.error ?? assign.error;

  const submit = form.handleSubmit(async (v) => {
    patch.reset();
    assign.reset();
    try {
      // One after another: each write returns the next batch version, which the next one sends.
      const body = patchBody(base, v);
      let current = base;
      if (Object.keys(body).length > 0) {
        current = await patch.mutateAsync({ ...body, version: base.version });
        setBase(current);
      }
      const as = current.assignments;
      if (!sameIds(v.approvers, as.approvers) || !sameIds(v.purchasers, as.purchasers)) {
        await assign.mutateAsync({ approvers: v.approvers, purchasers: v.purchasers, version: current.version });
      }
      onClose();
    } catch {
      /* shown in the alert below */
    }
  });
  return (
    <>
      <Dialog.Body>
        <form id="edit-batch-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            <FormField label={t('create.title')} required errorText={fieldError(err.title)}>
              <Input maxLength={200} {...form.register('title')} />
            </FormField>
            <FormField label={t('create.description')}>
              <Textarea autoresize rows={2} {...form.register('description')} />
            </FormField>
            <FormField label={t('header.deadline')} errorText={fieldError(err.deadline)}>
              <Input type="datetime-local" {...form.register('deadline')} />
            </FormField>
            <Controller control={form.control} name="visibility" render={({ field }) => (
              <SelectField
                label={t('header.visibility')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
                options={[{ value: 'inherit', label: t('visibility.inherit') }, { value: 'public', label: t('visibility.public') }, { value: 'members', label: t('visibility.members') }]}
              />
            )} />
            <Controller control={form.control} name="approvers" render={({ field }) => (
              <Fieldset.Root>
                <Fieldset.Legend textStyle="sm" fontWeight="medium">{t('assignments.approvers')}</Fieldset.Legend>
                <CheckboxGroup value={field.value} onValueChange={field.onChange}>
                  <Box maxH="40" overflowY="auto" borderWidth="1px" rounded="md" px="3" py="2">
                    <Stack gap="1.5">
                      {options.map((o) => (
                        <Checkbox.Root key={o.value} value={o.value} size="sm">
                          <Checkbox.HiddenInput />
                          <Checkbox.Control />
                          <Checkbox.Label>{o.label}</Checkbox.Label>
                        </Checkbox.Root>
                      ))}
                    </Stack>
                  </Box>
                </CheckboxGroup>
              </Fieldset.Root>
            )} />
            <Controller control={form.control} name="purchasers" render={({ field }) => (
              <Fieldset.Root>
                <Fieldset.Legend textStyle="sm" fontWeight="medium">{t('assignments.purchasers')}</Fieldset.Legend>
                <CheckboxGroup value={field.value} onValueChange={field.onChange}>
                  <Box maxH="40" overflowY="auto" borderWidth="1px" rounded="md" px="3" py="2">
                    {purchaserOptions.length === 0 && <Text textStyle="sm" color="fg.muted">{t('assignments.none')}</Text>}
                    <Stack gap="1.5">
                      {purchaserOptions.map((o) => (
                        <Checkbox.Root key={o.value} value={o.value} size="sm">
                          <Checkbox.HiddenInput />
                          <Checkbox.Control />
                          <Checkbox.Label>{o.label}</Checkbox.Label>
                        </Checkbox.Root>
                      ))}
                    </Stack>
                  </Box>
                </CheckboxGroup>
              </Fieldset.Root>
            )} />
            <Text color="fg.muted">{t('assignments.purchasersHelp')}</Text>
            <ErrorAlert error={error} locked={locked} loadingLatest={loading} onLoadLatest={() => void loadLatest()} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="edit-batch-form" loading={patch.isPending || assign.isPending} disabled={locked}>{t('common:actions.save')}</Button>
      </DialogFooter>
    </>
  );
}

const draftSchema = z.object({ title: requiredText(200), description: z.string() });

/** A proposal draft: its proposer edits the title and description only (the rest belongs to the team's admins). */
function DraftInner({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const { t } = useTranslation('batches');
  const patch = usePatchBatch(batch.id);
  const toDraftForm = (b: Batch) => ({ title: b.title, description: b.description });
  const [base, setBase] = useState(batch);
  const form = useForm({ resolver: zodResolver(draftSchema), defaultValues: toDraftForm(batch) });
  const reload = useReloadBatch(batch.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    batchKey(batch.id),
    reload,
    (latest) => {
      setBase(latest);
      form.reset(toDraftForm(latest));
    },
    patch.reset,
  );
  const fieldError = useFieldError();
  const submit = form.handleSubmit((v) => {
    const body: PatchBatchRequest = {};
    if (v.title.trim() !== base.title) body.title = v.title.trim();
    if (v.description !== base.description) body.description = v.description;
    if (Object.keys(body).length === 0) return onClose();
    patch.mutate({ ...body, version: base.version }, { onSuccess: onClose });
  });
  return (
    <>
      <Dialog.Body>
        <form id="edit-draft-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            <FormField label={t('create.title')} required errorText={fieldError(form.formState.errors.title)}>
              <Input maxLength={200} {...form.register('title')} />
            </FormField>
            <FormField label={t('create.description')}>
              <Textarea autoresize rows={2} {...form.register('description')} />
            </FormField>
            <ErrorAlert error={patch.error} locked={locked} loadingLatest={loading} onLoadLatest={() => void loadLatest()} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="edit-draft-form" loading={patch.isPending} disabled={locked}>{t('common:actions.save')}</Button>
      </DialogFooter>
    </>
  );
}

/** Which form is open is fixed when the dialog opens, so a refetch never swaps it under the user's input. */
function Content({ batch, onClose, ...team }: Team & { batch: Batch; onClose: () => void }) {
  const [draft] = useState(batch.status === 'proposal_draft');
  // Only an open dialog releases the lock when it goes: another dialog may hold the batch in conflict.
  useUnlockOnLeave(batchKey(batch.id));
  return draft ? <DraftInner batch={batch} onClose={onClose} /> : <Inner batch={batch} {...team} onClose={onClose} />;
}

/** Edit details and assignments; the assignee pickers only offer team members. A proposal draft offers title and description only. */
export function EditBatchModal({ open, batch, onClose, ...team }: Team & { open: boolean; batch: Batch; onClose: () => void }) {
  const { t } = useTranslation('batches');
  // Closing the dialog releases a conflict lock.
  const close = () => {
    unlockConflict(batchKey(batch.id));
    onClose();
  };
  return (
    <AppDialog open={open} onClose={close} title={t('edit.title')}>
      <Content batch={batch} {...team} onClose={close} />
    </AppDialog>
  );
}
