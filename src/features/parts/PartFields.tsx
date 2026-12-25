import { CheckboxCard, Fieldset, Input, SimpleGrid, Stack, Textarea } from '@chakra-ui/react';
import type { Control, UseFormReturn } from 'react-hook-form';
import { Controller } from 'react-hook-form';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import type { Category } from '../../api/partbook/generated/model';
import { CategoryPicker } from './CategoryPicker';
import { TRACKING_MODES, type PartValues } from './partForm';
import { useCategories, useUnits } from '../catalog/reference';

interface Props {
  form: UseFormReturn<PartValues>;
  /** The category cannot be changed (a variant keeps its template part's category). */
  categoryLocked?: boolean;
  /** The helper text of the locked category field, when not the default one. */
  categoryHelp?: string;
  /** The categories to choose from, when not all of them. */
  categories?: readonly Category[];
  /** Helper text of the category field while it can be changed. */
  categoryNote?: string;
  /** Shown right after the category. */
  children?: ReactNode;
}

const FLAGS = ['isTemplate', 'isVirtual', 'isPurchaseable', 'isAssembly'] as const;

/** The fields of a part itself (not its parameters), shared by creating and editing. */
export function PartFields({ form, categoryLocked = false, categoryHelp, categories: offered, categoryNote, children }: Props) {
  const { t } = useTranslation('parts');
  const all = useCategories();
  const categories = offered ?? all.categories;
  const { units } = useUnits();
  const fieldError = useFieldError();
  const err = form.formState.errors;
  return (
    <Stack gap="3">
      <FormField label={t('name')} required errorText={fieldError(err.name)}><Input maxLength={200} {...form.register('name')} /></FormField>
      <Controller control={form.control as Control<PartValues>} name="categoryId" render={({ field }) => (
        <CategoryPicker
          label={t('category')} required categories={categories} value={field.value} onChange={field.onChange} onBlur={field.onBlur}
          disabled={categoryLocked} errorText={fieldError(err.categoryId)} placeholder={t('chooseCategory')}
          helperText={categoryLocked ? (categoryHelp ?? t('categoryLocked')) : categoryNote}
        />
      )} />
      {children}
      <SimpleGrid columns={{ base: 1, md: 2 }} gap="3">
        <Controller control={form.control as Control<PartValues>} name="unit" render={({ field }) => (
          <SelectField
            label={t('unit')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur}
            errorText={fieldError(err.unit)} placeholder={t('pieces')}
            // A unit written some other way (a source file may use an alias) stays chosen as it is.
            options={[...new Set([...units.map((u) => u.symbol), ...(field.value ? [field.value] : [])])]}
          />
        )} />
        <Controller control={form.control as Control<PartValues>} name="trackingMode" render={({ field }) => (
          <SelectField
            label={t('trackingMode')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
            errorText={fieldError(err.trackingMode)} options={TRACKING_MODES.map((m) => ({ value: m, label: t(`tracking.${m}`) }))}
          />
        )} />
      </SimpleGrid>
      <FormField label={t('description')} errorText={fieldError(err.description)}>
        <Textarea autoresize rows={3} maxLength={2000} {...form.register('description')} />
      </FormField>
      <Fieldset.Root>
        <Fieldset.Legend textStyle="sm" fontWeight="medium">{t('flagsLegend')}</Fieldset.Legend>
        <SimpleGrid columns={{ base: 1, md: 2 }} gap="3">
          {FLAGS.map((flag) => (
            <Controller key={flag} control={form.control as Control<PartValues>} name={flag} render={({ field }) => (
              <CheckboxCard.Root size="sm" checked={field.value} onCheckedChange={(e) => field.onChange(e.checked === true)}>
                <CheckboxCard.HiddenInput onBlur={field.onBlur} />
                <CheckboxCard.Control>
                  <CheckboxCard.Content>
                    <CheckboxCard.Label>{t(`flagLabels.${flag}`)}</CheckboxCard.Label>
                    <CheckboxCard.Description>{t(`flagDescriptions.${flag}`)}</CheckboxCard.Description>
                  </CheckboxCard.Content>
                  <CheckboxCard.Indicator />
                </CheckboxCard.Control>
              </CheckboxCard.Root>
            )} />
          ))}
        </SimpleGrid>
      </Fieldset.Root>
    </Stack>
  );
}
