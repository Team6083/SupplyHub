import { Button, HStack, Stack } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Part } from '../../api/partbook/generated/model';
import { partKey, useUpdatePart } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useServerFieldErrors } from '../../components/ui/form';
import { PartFields } from './PartFields';
import { partField, partSchema, partValues, patchBody, type PartValues } from './partForm';

interface Props {
  part: Part;
  onDone: () => void;
  /** Refetches the part (after a conflict), resolving to its latest data. */
  reload: () => Promise<Part | undefined>;
}

/**
 * Edits the part's own fields in place. The form works from the part as it was when editing began; the version it
 * sends is that part's, never a background refetch's. A version conflict keeps what was typed and locks Save until
 * "Load latest" has replaced the input (and that version) with the current data.
 */
export function PartEditForm({ part, onDone, reload }: Props) {
  const { t } = useTranslation('parts');
  const [base, setBase] = useState(part);
  const update = useUpdatePart(part.id);
  const form = useForm<PartValues>({ resolver: zodResolver(partSchema), defaultValues: partValues(part) });
  const rest = useServerFieldErrors(form, update.error, partField);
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
    <form onSubmit={submit} noValidate aria-label={t('editPart')}>
      <Stack gap="3">
        <PartFields form={form} categoryLocked={part.variantOfId !== null} />
        <ErrorAlert error={update.error} locked={locked} issues={rest} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
        <HStack>
          <Button type="submit" loading={update.isPending} disabled={locked}>{t('common:actions.save')}</Button>
          <Button variant="outline" type="button" onClick={() => { unlockConflict(partKey(part.id)); onDone(); }}>{t('common:actions.cancel')}</Button>
        </HStack>
      </Stack>
    </form>
  );
}
