import { Button, HStack, Stack } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Part } from '../../api/partbook/generated/model';
import { useUpdatePart } from '../../api/partbook/mutations';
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
 * Edits the part's own fields in place. A version conflict keeps what was typed and offers "Load latest", which
 * replaces the input with the current data; nothing is resent automatically.
 */
export function PartEditForm({ part, onDone, reload }: Props) {
  const { t } = useTranslation('parts');
  const update = useUpdatePart(part.id);
  const form = useForm<PartValues>({ resolver: zodResolver(partSchema), defaultValues: partValues(part) });
  const rest = useServerFieldErrors(form, update.error, partField);
  const [loadingLatest, setLoadingLatest] = useState(false);

  const submit = form.handleSubmit((v) => {
    const patch = patchBody(part, v);
    if (Object.keys(patch).length === 0) return onDone();
    update.mutate(patch, { onSuccess: () => { toaster.success({ title: t('savedToast') }); onDone(); } });
  });
  const loadLatest = async () => {
    setLoadingLatest(true);
    try {
      const latest = await reload();
      if (latest) form.reset(partValues(latest));
      update.reset();
    } finally { setLoadingLatest(false); }
  };

  return (
    <form onSubmit={submit} noValidate aria-label={t('editPart')}>
      <Stack gap="3">
        <PartFields form={form} categoryLocked={part.variantOfId !== null} />
        <ErrorAlert error={update.error} issues={rest} onLoadLatest={() => void loadLatest()} loadingLatest={loadingLatest} />
        <HStack gap="2">
          <Button size="sm" type="submit" loading={update.isPending}>{t('common:actions.save')}</Button>
          <Button size="sm" variant="outline" type="button" onClick={onDone}>{t('common:actions.cancel')}</Button>
        </HStack>
      </Stack>
    </form>
  );
}
