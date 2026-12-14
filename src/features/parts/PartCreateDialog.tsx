import { Button, Dialog, Stack } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Part } from '../../api/partbook/generated/model';
import { useCreatePart } from '../../api/partbook/mutations';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { useServerFieldErrors } from '../../components/ui/form';
import { PartFields } from './PartFields';
import { createBody, partField, partSchema, partValues, type PartValues } from './partForm';

interface Props {
  /** The template part to make a variant of; its category is kept. */
  templatePart?: Part | null;
  onClose: () => void;
  /** Called with the new part. */
  onCreated: (part: Part) => void;
}

/** The dialog for creating a part (or a variant of a template part). Parameters are set on the part's page afterwards. */
export function PartCreateDialog({ templatePart, onClose, onCreated }: Props) {
  const { t } = useTranslation('parts');
  return (
    <AppDialog open onClose={onClose} title={templatePart ? t('newVariantOf', { name: templatePart.name }) : t('newPart')} size="lg">
      <PartCreateForm templatePart={templatePart} onCreated={onCreated} />
    </AppDialog>
  );
}

function PartCreateForm({ templatePart, onCreated }: Pick<Props, 'templatePart' | 'onCreated'>) {
  const { t } = useTranslation('parts');
  const create = useCreatePart();
  const form = useForm<PartValues>({
    resolver: zodResolver(partSchema),
    // A variant keeps its template part's category and unit, and is a part of its own.
    defaultValues: partValues(null, templatePart ? { categoryId: templatePart.categoryId, unit: templatePart.unit ?? '', trackingMode: templatePart.trackingMode } : {}),
  });
  const rest = useServerFieldErrors(form, create.error, partField);
  const submit = form.handleSubmit((v) => {
    create.mutate(createBody(v, templatePart?.id), {
      onSuccess: (part) => {
        toaster.success({ title: t('createdToast') });
        onCreated(part);
      },
    });
  });
  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <PartFields form={form} categoryLocked={!!templatePart} categoryHelp={t('categoryLockedNew')} />
          <ErrorAlert error={create.error} issues={rest} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={create.isPending}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}
