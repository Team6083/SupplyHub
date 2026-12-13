import { Checkbox, HStack, Input, Stack, Textarea } from '@chakra-ui/react';
import type { Control, UseFormReturn } from 'react-hook-form';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { categoryOptions } from './categories';
import { TRACKING_MODES, type PartValues } from './partForm';
import { useCategories, useUnits } from './reference';

interface Props {
  form: UseFormReturn<PartValues>;
  /** The category cannot be changed (a variant keeps its template part's category). */
  categoryLocked?: boolean;
}

const FLAGS = ['isTemplate', 'isVirtual', 'isPurchaseable', 'isAssembly'] as const;

/** The fields of a part itself (not its parameters), shared by creating and editing. */
export function PartFields({ form, categoryLocked = false }: Props) {
  const { t } = useTranslation('parts');
  const { categories } = useCategories();
  const { units } = useUnits();
  const fieldError = useFieldError();
  const err = form.formState.errors;
  return (
    <Stack gap="3">
      <FormField label={t('name')} required errorText={fieldError(err.name)}><Input maxLength={200} {...form.register('name')} /></FormField>
      <Controller control={form.control as Control<PartValues>} name="categoryId" render={({ field }) => (
        <SelectField
          label={t('category')} required name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur}
          disabled={categoryLocked} errorText={fieldError(err.categoryId)} placeholder={t('chooseCategory')} options={categoryOptions(categories)}
          helperText={categoryLocked ? t('categoryLocked') : undefined}
        />
      )} />
      <HStack align="start" gap="3" wrap="wrap">
        <Controller control={form.control as Control<PartValues>} name="unit" render={({ field }) => (
          <SelectField
            label={t('unit')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur}
            errorText={fieldError(err.unit)} placeholder={t('pieces')} options={units.map((u) => ({ value: u.symbol, label: u.symbol }))} w="48"
          />
        )} />
        <Controller control={form.control as Control<PartValues>} name="trackingMode" render={({ field }) => (
          <SelectField
            label={t('trackingMode')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
            errorText={fieldError(err.trackingMode)} options={TRACKING_MODES.map((m) => ({ value: m, label: t(`tracking.${m}`) }))} w="48"
          />
        )} />
      </HStack>
      <HStack gap="4" wrap="wrap">
        {FLAGS.map((flag) => (
          <Controller key={flag} control={form.control as Control<PartValues>} name={flag} render={({ field }) => (
            <Checkbox.Root size="sm" checked={field.value} onCheckedChange={(e) => field.onChange(e.checked === true)}>
              <Checkbox.HiddenInput onBlur={field.onBlur} />
              <Checkbox.Control />
              <Checkbox.Label>{t(`flagLabels.${flag}`)}</Checkbox.Label>
            </Checkbox.Root>
          )} />
        ))}
      </HStack>
      <FormField label={t('description')} errorText={fieldError(err.description)}>
        <Textarea autoresize rows={3} maxLength={2000} {...form.register('description')} />
      </FormField>
    </Stack>
  );
}
