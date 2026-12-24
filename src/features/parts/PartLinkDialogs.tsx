import { Button, Checkbox, Dialog, Input, Stack, Text, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ApiError, toaster } from '@team6083/ui';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { manufacturerPartKey, supplierPartKey, useCreateManufacturerPart, useCreateSupplierPart, useManufacturerPartWrite, useSupplierPartWrite } from '../../api/partbook/mutations';
import { useListPartManufacturerParts } from '../../api/partbook/generated/endpoints';
import type { ManufacturerPart, Part, SupplierPart } from '../../api/partbook/generated/model';
import { errorMessage } from '../../api/errors';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { useFieldError, useServerFieldErrors } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { CompanyPicker } from '../companies/CompanyPicker';
import {
  manufacturerPartCreateBody, manufacturerPartField, manufacturerPartPatchBody, manufacturerPartSchema, manufacturerPartValues, pairedSupplierPartField,
  supplierPartCreateBody, supplierPartField, supplierPartPatchBody, supplierPartSchema, supplierPartValues, type ManufacturerPartValues, type SupplierPartValues,
} from './partLinkForms';
import { useCompanyLookup } from '../catalog/reference';
import { SupplierPartFields } from './SupplierPartFields';

interface DialogProps<Row> {
  open: boolean;
  onClose: () => void;
  part: Part;
  /** The row to edit, or null to add one. */
  row: Row | null;
  /** Refetches the row's list (after a conflict), resolving to the latest row. */
  reloadRow?: (id: string) => Promise<Row | undefined>;
}

export function ManufacturerPartDialog(props: DialogProps<ManufacturerPart>) {
  const { t } = useTranslation('parts');
  return (
    <AppDialog open={props.open} onClose={() => { if (props.row) unlockConflict(manufacturerPartKey(props.row.id)); props.onClose(); }} title={props.row ? t('editManufacturerPart') : t('addManufacturerPart')}>
      <ManufacturerPartForm {...props} />
    </AppDialog>
  );
}

/**
 * A 409 duplicate or a unit error about the paired supplier part names its fields too (a 400 invalid_request is handled
 * by useServerFieldErrors).
 */
function usePairedConflictErrors(form: UseFormReturn<ManufacturerPartValues>, supplier: UseFormReturn<SupplierPartValues>, error: unknown, sku: string) {
  const { t } = useTranslation();
  useEffect(() => {
    if (!(error instanceof ApiError) || error.code === 'invalid_request' || !Array.isArray(error.details.fields)) return;
    const names = (error.details.fields as { field: string }[]).map((f) => f.field);
    if (!names.some(pairedSupplierPartField)) return;
    for (const name of names) {
      const field = pairedSupplierPartField(name);
      if (field) supplier.setError(field, { type: 'server', message: error.code === 'duplicate' ? t('errors:duplicateField.sku', { value: sku }) : errorMessage(t, error) });
      else if (name === 'companyId') form.setError('companyId', { type: 'server', message: t('errors:fieldCodes.duplicate') });
    }
  }, [error, sku, form, supplier, t]);
}

function ManufacturerPartForm({ onClose, part, row, reloadRow }: DialogProps<ManufacturerPart>) {
  const { t } = useTranslation('parts');
  const create = useCreateManufacturerPart(part.id);
  const write = useManufacturerPartWrite();
  const mutation = row ? write : create;
  const form = useForm({ resolver: zodResolver(manufacturerPartSchema), defaultValues: manufacturerPartValues(row) });
  const fieldError = useFieldError();
  const rest = useServerFieldErrors(form, mutation.error, manufacturerPartField);
  // The form works from the row as it was when the dialog opened; Load latest replaces it.
  const [base, setBase] = useState(row);
  const { locked, loading, loadLatest } = useLoadLatest(
    manufacturerPartKey(row?.id ?? ''),
    async () => (row ? reloadRow?.(row.id) : undefined),
    (latest) => {
      setBase(latest);
      form.reset(manufacturerPartValues(latest));
    },
    mutation.reset,
  );
  const err = form.formState.errors;

  // Adding only: a company that is also a supplier can get the supplier part in the same request. It has a form of its
  // own, which is validated only while the box is on.
  const [companyId, mpn, url] = useWatch({ control: form.control, name: ['companyId', 'mpn', 'url'] });
  const company = useCompanyLookup(row ? undefined : companyId);
  const canAddSupplier = !row && company.data?.isSupplier === true;
  const [addSupplier, setAddSupplier] = useState(false);
  const withSupplier = canAddSupplier && addSupplier;
  // Saving waits for the company while the box is on: until it is known, the supplier part would be left out unnoticed.
  const undecided = !row && addSupplier && company.isLoading;
  const supplier = useForm({ resolver: zodResolver(supplierPartSchema), defaultValues: supplierPartValues(null) });
  // SKU and link follow the MPN and link above until they are typed into.
  const edited = useRef({ sku: false, url: false });
  const { setValue, getFieldState } = supplier;
  useEffect(() => {
    if (!edited.current.sku) setValue('sku', mpn, { shouldValidate: getFieldState('sku').invalid });
  }, [mpn, setValue, getFieldState]);
  useEffect(() => {
    if (!edited.current.url) setValue('url', url, { shouldValidate: getFieldState('url').invalid });
  }, [url, setValue, getFieldState]);
  useServerFieldErrors(supplier, create.error, pairedSupplierPartField);
  usePairedConflictErrors(form, supplier, create.error, create.variables?.supplierPart?.sku ?? '');
  const otherIssues = create.variables?.supplierPart ? rest.filter((i) => !pairedSupplierPartField(i.field)) : rest;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let paired: SupplierPartValues | undefined;
    // First, so that focus goes to an invalid field above rather than below.
    if (withSupplier) {
      supplier.setValue('companyId', companyId);
      await supplier.handleSubmit((s) => { paired = s; })();
    }
    await form.handleSubmit((v) => {
      const done = { onSuccess: () => { toaster.success({ title: t('savedToast') }); onClose(); } };
      if (base) {
        const patch = manufacturerPartPatchBody(base, v);
        if (Object.keys(patch).length === 0) return onClose();
        write.mutate({ row: base, patch }, done);
      } else if (!withSupplier || paired) create.mutate(manufacturerPartCreateBody(v, paired), done);
    })();
  };
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <Controller control={form.control} name="companyId" render={({ field }) => (
            <CompanyPicker label={t('manufacturer')} role="manufacturer" required value={field.value} onChange={field.onChange} errorText={fieldError(err.companyId)} />
          )} />
          <FormField label={t('mpn')} required errorText={fieldError(err.mpn)}><Input maxLength={100} {...form.register('mpn')} /></FormField>
          <FormField label={t('url')} errorText={fieldError(err.url)}><Input inputMode="url" {...form.register('url')} /></FormField>
          <FormField label={t('description')} errorText={fieldError(err.description)}><Textarea autoresize rows={2} maxLength={2000} {...form.register('description')} /></FormField>
          {canAddSupplier && (
            <Checkbox.Root size="sm" checked={addSupplier} onCheckedChange={(e) => setAddSupplier(e.checked === true)}>
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label>{t('alsoAddSupplierPart')}</Checkbox.Label>
            </Checkbox.Root>
          )}
          {withSupplier && (
            <Stack gap="3" role="group" aria-label={t('supplierPart')} borderWidth="1px" rounded="md" p="3">
              <Text textStyle="sm" fontWeight="semibold">{t('supplierPart')}</Text>
              <SupplierPartFields form={supplier} part={part} onEdit={(name) => { edited.current[name] = true; }} />
            </Stack>
          )}
          <ErrorAlert error={mutation.error} locked={locked} issues={otherIssues} onLoadLatest={row ? () => void loadLatest() : undefined} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={mutation.isPending} disabled={locked || undecided}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}

export function SupplierPartDialog(props: DialogProps<SupplierPart> & { prefill?: Partial<SupplierPartValues> }) {
  const { t } = useTranslation('parts');
  return (
    <AppDialog open={props.open} onClose={() => { if (props.row) unlockConflict(supplierPartKey(props.row.id)); props.onClose(); }} title={props.row ? t('editSupplierPart') : t('addSupplierPart')}>
      <SupplierPartForm {...props} />
    </AppDialog>
  );
}

function SupplierPartForm({ onClose, part, row, reloadRow, prefill }: DialogProps<SupplierPart> & { prefill?: Partial<SupplierPartValues> }) {
  const { t } = useTranslation('parts');
  const create = useCreateSupplierPart(part.id);
  const write = useSupplierPartWrite();
  const mutation = row ? write : create;
  const mparts = useListPartManufacturerParts(part.id, { status: 'all' });
  const form = useForm({ resolver: zodResolver(supplierPartSchema), defaultValues: supplierPartValues(row, prefill) });
  const fieldError = useFieldError();
  const rest = useServerFieldErrors(form, mutation.error, supplierPartField);
  const [base, setBase] = useState(row);
  const { locked, loading, loadLatest } = useLoadLatest(
    supplierPartKey(row?.id ?? ''),
    async () => (row ? reloadRow?.(row.id) : undefined),
    (latest) => {
      setBase(latest);
      form.reset(supplierPartValues(latest));
    },
    mutation.reset,
  );
  const err = form.formState.errors;

  const submit = form.handleSubmit((v) => {
    const done = { onSuccess: () => { toaster.success({ title: t('savedToast') }); onClose(); } };
    if (base) {
      const patch = supplierPartPatchBody(base, v);
      if (Object.keys(patch).length === 0) return onClose();
      write.mutate({ row: base, patch }, done);
    } else create.mutate(supplierPartCreateBody(v), done);
  });
  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <Controller control={form.control} name="companyId" render={({ field }) => (
            <CompanyPicker label={t('supplier')} role="supplier" required value={field.value} onChange={field.onChange} errorText={fieldError(err.companyId)} />
          )} />
          <SupplierPartFields form={form} part={part}>
            <Controller control={form.control} name="manufacturerPartId" render={({ field }) => (
              <SelectField label={t('manufacturerPart')} value={field.value} onChange={field.onChange} errorText={fieldError(err.manufacturerPartId)}
                placeholder={t('noManufacturerPart')} options={(mparts.data?.items ?? []).map((m) => ({ value: m.id, label: m.mpn }))} />
            )} />
          </SupplierPartFields>
          <ErrorAlert error={mutation.error} locked={locked} issues={rest} onLoadLatest={row ? () => void loadLatest() : undefined} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={mutation.isPending} disabled={locked}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}
