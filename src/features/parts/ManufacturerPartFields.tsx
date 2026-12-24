import { Input, Textarea } from '@chakra-ui/react';
import type { ReactNode } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import type { ManufacturerPartValues } from './partLinkForms';

/** A manufacturer part's own fields, after the field that chooses its company (`children`). */
export function ManufacturerPartFields({ form, children }: { form: UseFormReturn<ManufacturerPartValues>; children: ReactNode }) {
  const { t } = useTranslation('parts');
  const fieldError = useFieldError();
  const err = form.formState.errors;
  return (
    <>
      {children}
      <FormField label={t('mpn')} required errorText={fieldError(err.mpn)}><Input maxLength={100} {...form.register('mpn')} /></FormField>
      <FormField label={t('url')} errorText={fieldError(err.url)}><Input inputMode="url" {...form.register('url')} /></FormField>
      <FormField label={t('description')} errorText={fieldError(err.description)}><Textarea autoresize rows={2} maxLength={2000} {...form.register('description')} /></FormField>
    </>
  );
}
