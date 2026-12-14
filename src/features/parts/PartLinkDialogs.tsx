import { Dialog, Input, Stack, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '@chakra-ui/react';
import { manufacturerPartKey, supplierPartKey, useCreateManufacturerPart, useCreateSupplierPart, useManufacturerPartWrite, useSupplierPartWrite } from '../../api/partbook/mutations';
import { useListPartManufacturerParts } from '../../api/partbook/generated/endpoints';
import type { ManufacturerPart, Part, SupplierPart } from '../../api/partbook/generated/model';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { useFieldError, useServerFieldErrors } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { CompanyPicker } from '../companies/CompanyPicker';
import {
  manufacturerPartCreateBody, manufacturerPartField, manufacturerPartPatchBody, manufacturerPartSchema, manufacturerPartValues,
  supplierPartCreateBody, supplierPartField, supplierPartPatchBody, supplierPartSchema, supplierPartValues, type SupplierPartValues,
} from './partLinkForms';
import { compatibleUnits, useUnits } from '../catalog/reference';

interface DialogProps<Row> {
  /** Called with the new row after it has been created (add only). */
  onCreated?: (row: Row) => void;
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

function ManufacturerPartForm({ onClose, part, row, reloadRow, onCreated }: DialogProps<ManufacturerPart>) {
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

  const submit = form.handleSubmit((v) => {
    const done = { onSuccess: () => { toaster.success({ title: t('savedToast') }); onClose(); } };
    if (base) {
      const patch = manufacturerPartPatchBody(base, v);
      if (Object.keys(patch).length === 0) return onClose();
      write.mutate({ row: base, patch }, done);
    } else create.mutate(manufacturerPartCreateBody(v), { onSuccess: (created) => { toaster.success({ title: t('savedToast') }); onClose(); onCreated?.(created); } });
  });
  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <Controller control={form.control} name="companyId" render={({ field }) => (
            <CompanyPicker label={t('manufacturer')} role="manufacturer" required value={field.value} onChange={field.onChange} errorText={fieldError(err.companyId)} />
          )} />
          <FormField label={t('mpn')} required errorText={fieldError(err.mpn)}><Input maxLength={100} {...form.register('mpn')} /></FormField>
          <FormField label={t('url')} errorText={fieldError(err.url)}><Input inputMode="url" {...form.register('url')} /></FormField>
          <FormField label={t('description')} errorText={fieldError(err.description)}><Textarea autoresize rows={2} maxLength={2000} {...form.register('description')} /></FormField>
          <ErrorAlert error={mutation.error} locked={locked} issues={rest} onLoadLatest={row ? () => void loadLatest() : undefined} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={mutation.isPending} disabled={locked}>{t('common:actions.save')}</Button></DialogFooter>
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
  const { units } = useUnits();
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
  const packUnits = compatibleUnits(units, part.unit);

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
          <FormField label={t('sku')} helperText={t('skuOrUrlHelp')} errorText={fieldError(err.sku)}><Input maxLength={100} {...form.register('sku')} /></FormField>
          <FormField label={t('url')} errorText={fieldError(err.url)}><Input inputMode="url" {...form.register('url')} /></FormField>
          <Stack direction={{ base: 'column', sm: 'row' }} gap="3">
            <FormField label={t('packQuantity')} required errorText={fieldError(err.packQuantity)}><Input {...form.register('packQuantity')} /></FormField>
            <Controller control={form.control} name="packUnit" render={({ field }) => (
              <SelectField label={t('packUnit')} value={field.value} onChange={field.onChange} errorText={fieldError(err.packUnit)}
                placeholder={part.unit ?? t('pieces')} options={packUnits.map((u) => ({ value: u.symbol, label: u.symbol }))} />
            )} />
          </Stack>
          <Controller control={form.control} name="manufacturerPartId" render={({ field }) => (
            <SelectField label={t('manufacturerPart')} value={field.value} onChange={field.onChange} errorText={fieldError(err.manufacturerPartId)}
              placeholder={t('noManufacturerPart')} options={(mparts.data?.items ?? []).map((m) => ({ value: m.id, label: m.mpn }))} />
          )} />
          <FormField label={t('description')} errorText={fieldError(err.description)}><Textarea autoresize rows={2} maxLength={2000} {...form.register('description')} /></FormField>
          <ErrorAlert error={mutation.error} locked={locked} issues={rest} onLoadLatest={row ? () => void loadLatest() : undefined} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={mutation.isPending} disabled={locked}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}
