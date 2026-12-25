import { Checkbox, Fieldset, HStack, Input, Textarea } from '@chakra-ui/react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import type { CompanyValues } from './companyForm';
import { CurrencyInput } from './CurrencyInput';

/** A company's fields, shared by its dialog and by "Suggest a change". */
export function CompanyFields({ form, supplierRequired }: { form: UseFormReturn<CompanyValues>; supplierRequired?: boolean }) {
  const { t } = useTranslation('companies');
  const fieldError = useFieldError();
  const err = form.formState.errors;
  return (
    <>
      <FormField label={t('name')} required errorText={fieldError(err.name)}><Input maxLength={200} {...form.register('name')} /></FormField>
      <FormField label={t('aliases')} helperText={t('aliasesHelp')} errorText={fieldError(err.aliases)}>
        <Textarea autoresize rows={2} {...form.register('aliases')} />
      </FormField>
      <Controller control={form.control} name="roles" render={({ field }) => (
        <Fieldset.Root invalid={!!err.roles}>
          <Fieldset.Legend textStyle="sm" fontWeight="medium">{t('type')}</Fieldset.Legend>
          <HStack gap="4">
            {(['supplier', 'manufacturer'] as const).map((r) => (
              <Checkbox.Root size="sm"
                key={r} checked={field.value.includes(r)} disabled={supplierRequired && r === 'supplier'}
                onCheckedChange={(e) => field.onChange(e.checked === true ? [...field.value.filter((x) => x !== r), r] : field.value.filter((x) => x !== r))}
              >
                <Checkbox.HiddenInput onBlur={field.onBlur} />
                <Checkbox.Control />
                <Checkbox.Label>{t(r)}</Checkbox.Label>
              </Checkbox.Root>
            ))}
          </HStack>
          <Fieldset.ErrorText>{fieldError(err.roles as { message?: string } | undefined)}</Fieldset.ErrorText>
        </Fieldset.Root>
      )} />
      <FormField label={t('website')} errorText={fieldError(err.website)}>
        <Input inputMode="url" {...form.register('website')} />
      </FormField>
      <Controller control={form.control} name="currency" render={({ field }) => (
        <FormField label={t('currency')} helperText={t('currencyHelp')} errorText={fieldError(err.currency)}>
          <CurrencyInput name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} placeholder={t('noCurrency')} />
        </FormField>
      )} />
      <FormField label={t('description')} errorText={fieldError(err.description)}>
        <Textarea autoresize rows={3} maxLength={2000} {...form.register('description')} />
      </FormField>
    </>
  );
}
