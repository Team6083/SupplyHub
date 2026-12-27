import { Input, Stack, Textarea } from '@chakra-ui/react';
import type { ReactNode } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Part } from '../../api/partbook/generated/model';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { compatibleUnits, useUnits } from '../catalog/reference';
import type { SupplierPartValues } from './partLinkForms';

interface Props {
  form: UseFormReturn<SupplierPartValues>;
  part: Pick<Part, 'unit'>;
  /** The user typed into a field that may be prefilled. */
  onEdit?: (name: 'sku' | 'url') => void;
  /** Shown below these fields. */
  notes?: Partial<Record<'sku' | 'url' | 'gtin', ReactNode>>;
  /** Fields shown before the description. */
  children?: ReactNode;
}

/** A supplier part's own fields (not its company or manufacturer part), shared by the dialogs that create or change one. */
export function SupplierPartFields({ form, part, onEdit, notes, children }: Props) {
  const { t } = useTranslation('parts');
  const { units } = useUnits();
  const fieldError = useFieldError();
  const err = form.formState.errors;
  const packUnits = compatibleUnits(units, part.unit).map((u) => u.symbol);
  // A unit the record already has stays selectable, whatever it is.
  const own = form.formState.defaultValues?.packUnit;
  if (own && !packUnits.includes(own)) packUnits.push(own);
  return (
    <>
      <Stack gap="1">
        <FormField label={t('sku')} helperText={t('skuOrUrlHelp')} errorText={fieldError(err.sku)}><Input maxLength={100} {...form.register('sku', { onChange: () => onEdit?.('sku') })} /></FormField>
        {notes?.sku}
      </Stack>
      <Stack gap="1">
        <FormField label={t('url')} errorText={fieldError(err.url)}><Input inputMode="url" {...form.register('url', { onChange: () => onEdit?.('url') })} /></FormField>
        {notes?.url}
      </Stack>
      <Stack gap="1">
        <FormField label={t('barcode')} errorText={fieldError(err.gtin)}>
          {/* A barcode scanner types the digits and then Enter, which must not save the form. */}
          <Input inputMode="numeric" {...form.register('gtin')} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        </FormField>
        {notes?.gtin}
      </Stack>
      <Stack direction={{ base: 'column', sm: 'row' }} gap="3">
        <FormField label={t('packQuantity')} required errorText={fieldError(err.packQuantity)}><Input {...form.register('packQuantity')} /></FormField>
        <Controller control={form.control} name="packUnit" render={({ field }) => (
          <SelectField label={t('packUnit')} value={field.value} onChange={field.onChange} errorText={fieldError(err.packUnit)}
            placeholder={part.unit ?? t('pieces')} options={packUnits} />
        )} />
      </Stack>
      {children}
      <FormField label={t('description')} errorText={fieldError(err.description)}><Textarea autoresize rows={2} maxLength={2000} {...form.register('description')} /></FormField>
    </>
  );
}
