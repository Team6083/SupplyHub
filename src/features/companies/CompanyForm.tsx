import { Button, Checkbox, CheckboxGroup, Fieldset, HStack, Input, Stack, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Company } from '../../api/partbook/generated/model';
import { companyKey, useCreateCompany, useUpdateCompany } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { FormField } from '../../components/ui/field';
import { useFieldError, useServerFieldErrors } from '../../components/ui/form';
import { companyField, companySchema, companyValues, createBody, patchBody } from './companyForm';
import { CurrencyInput } from './CurrencyInput';

interface Props {
  /** The company to edit, or null to create one. */
  company: Company | null;
  /** Called with the saved company. */
  onSaved: (company: Company) => void;
  onCancel: () => void;
  /** Refetches the company (after a conflict), resolving to its latest data. */
  reload?: () => Promise<Company | undefined>;
}

/**
 * Create or edit a company. On a version conflict the form keeps what the user typed; "Load latest" replaces it with
 * the current data. Nothing is resent automatically.
 */
export function CompanyForm({ company, onSaved, onCancel, reload }: Props) {
  const { t } = useTranslation('companies');
  // The form works from the company as it was when editing began (see useLoadLatest).
  const [base, setBase] = useState(company);
  const create = useCreateCompany();
  const update = useUpdateCompany(company?.id ?? '');
  const mutation = company ? update : create;
  const form = useForm({ resolver: zodResolver(companySchema), defaultValues: companyValues(company) });
  const fieldError = useFieldError();
  const rest = useServerFieldErrors(form, mutation.error, companyField);
  const { locked, loading, loadLatest } = useLoadLatest(
    companyKey(company?.id ?? ''),
    async () => reload?.(),
    (latest) => {
      setBase(latest);
      form.reset(companyValues(latest));
    },
    mutation.reset,
  );
  const err = form.formState.errors;

  const submit = form.handleSubmit((v) => {
    if (company && base) {
      const patch = patchBody(base, v);
      if (Object.keys(patch).length === 0) return onCancel();
      update.mutate({ version: base.version, patch }, { onSuccess: (saved) => { toaster.success({ title: t('savedToast') }); onSaved(saved); } });
    } else {
      create.mutate(createBody(v), { onSuccess: (saved) => { toaster.success({ title: t('createdToast') }); onSaved(saved); } });
    }
  });

  return (
    <form onSubmit={submit} noValidate aria-label={company ? t('edit') : t('create')}>
      <Stack gap="3">
        <FormField label={t('name')} required errorText={fieldError(err.name)}><Input maxLength={200} {...form.register('name')} /></FormField>
        <FormField label={t('aliases')} helperText={t('aliasesHelp')} errorText={fieldError(err.aliases)}>
          <Textarea autoresize rows={2} {...form.register('aliases')} />
        </FormField>
        <Controller control={form.control} name="roles" render={({ field }) => (
          <Fieldset.Root invalid={!!err.roles}>
            <Fieldset.Legend textStyle="sm" fontWeight="medium">{t('type')}</Fieldset.Legend>
            <CheckboxGroup value={field.value} onValueChange={field.onChange}>
              <HStack gap="4">
                {(['supplier', 'manufacturer'] as const).map((r) => (
                  <Checkbox.Root key={r} value={r}>
                    <Checkbox.HiddenInput onBlur={field.onBlur} />
                    <Checkbox.Control />
                    <Checkbox.Label>{t(r)}</Checkbox.Label>
                  </Checkbox.Root>
                ))}
              </HStack>
            </CheckboxGroup>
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
        <ErrorAlert error={mutation.error} locked={locked} issues={rest} onLoadLatest={reload ? () => void loadLatest() : undefined} loadingLatest={loading} />
        <HStack gap="2">
          <Button type="submit" loading={mutation.isPending} disabled={locked}>{t('common:actions.save')}</Button>
          <Button variant="outline" type="button" onClick={() => { if (company) unlockConflict(companyKey(company.id)); onCancel(); }}>{t('common:actions.cancel')}</Button>
        </HStack>
      </Stack>
    </form>
  );
}
