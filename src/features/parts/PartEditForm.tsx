import { Button, Dialog, Stack } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Part } from '../../api/partbook/generated/model';
import { partKey, useUpdatePart } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { useServerFieldErrors } from '../../components/ui/form';
import { templateName, useTemplates } from '../catalog/reference';
import { PartFields } from './PartFields';
import { partField, partSchema, partValues, patchBody, type PartValues } from './partForm';

interface Props {
  part: Part;
  onDone: () => void;
  /** Refetches the part (after a conflict), resolving to its latest data. */
  reload: () => Promise<Part | undefined>;
}

/** The dialog for editing a part's own fields. Closing it, by Cancel or otherwise, releases a conflict lock. */
export function PartEditDialog(props: Props) {
  const { t } = useTranslation('parts');
  return (
    <AppDialog open onClose={() => { unlockConflict(partKey(props.part.id)); props.onDone(); }} title={t('editPart')} size="lg">
      <PartEditForm {...props} />
    </AppDialog>
  );
}

/**
 * The form of the part edit dialog. The form works from the part as it was when editing began; the version it
 * sends is that part's, never a background refetch's. A version conflict keeps what was typed and locks Save until
 * "Load latest" has replaced the input (and that version) with the current data.
 */
function PartEditForm({ part, onDone, reload }: Props) {
  const { t } = useTranslation('parts');
  const [base, setBase] = useState(part);
  const update = useUpdatePart(part.id);
  const form = useForm<PartValues>({ resolver: zodResolver(partSchema), defaultValues: partValues(part) });
  const rest = useServerFieldErrors(form, update.error, partField);
  // The list of what variants fill in has no field here. An entry is refused when the category is changed to one
  // without it, so it is said under the category.
  const listIssue = rest.find((issue) => /^variantParameters(\[\d+\])?$/.test(issue.field));
  const { byId } = useTemplates();
  const { setError } = form;
  useEffect(() => {
    if (!listIssue) return;
    const index = /\[(\d+)\]/.exec(listIssue.field)?.[1];
    const ids = index === undefined ? base.variantParameters : base.variantParameters.slice(Number(index), Number(index) + 1);
    setError('categoryId', { type: 'server', message: t('variantParameterNotInCategory', { name: ids.map((id) => templateName(byId, id)).join(', ') }) });
  }, [listIssue, base, byId, setError, t]);
  const { locked, loading, loadLatest } = useLoadLatest(
    partKey(part.id),
    reload,
    (latest) => {
      setBase(latest);
      form.reset(partValues(latest));
    },
    update.reset,
  );

  const submit = form.handleSubmit((v) => {
    const patch = patchBody(base, v);
    if (Object.keys(patch).length === 0) return onDone();
    update.mutate({ version: base.version, patch }, { onSuccess: () => { toaster.success({ title: t('savedToast') }); onDone(); } });
  });

  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <PartFields form={form} categoryLocked={part.variantOfId !== null} variant={part.variantOfId !== null} />
          <ErrorAlert error={update.error} locked={locked} issues={rest.filter((issue) => issue !== listIssue)} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={update.isPending} disabled={locked}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}
