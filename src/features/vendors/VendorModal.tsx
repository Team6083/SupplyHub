import { Button, Dialog, Input, Stack, Switch, Text, Textarea } from '@chakra-ui/react';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useMeta } from '../../api/procurementHub/meta';
import { useCreateVendor, usePutVendor, useReloadVendor, type VendorBody } from '../../api/procurementHub/vendors';
import { vendorKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import type { Vendor } from '../../api/procurementHub/types';
import { StatusBadge } from '../../components/StatusBadge';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { requiredText, useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { safeHttpUrl } from '../batches/itemForm';

const vendorSchema = z.object({
  name: requiredText(200),
  aliases: z.string(),
  currency: z.string(),
  website: z.string().trim().refine((v) => v === '' || safeHttpUrl(v) !== undefined, 'admin:vendors.badUrl'),
  notes: z.string(),
  active: z.boolean(),
});

function Inner({ vendor, onClose }: { vendor: Vendor | null; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const meta = useMeta();
  const create = useCreateVendor();
  const put = usePutVendor();
  const partbookEnabled = meta.data?.partbookEnabled ?? false;
  const baseCurrency = meta.data?.baseCurrency ?? '';
  const currencies = meta.data?.supportedCurrencies ?? [];
  const toForm = (v: Vendor | null) => ({
    name: v?.name ?? '', aliases: (v?.aliases ?? []).join('\n'), currency: v?.defaultCurrency ?? baseCurrency,
    website: v?.website ?? '', notes: v?.notes ?? '', active: v?.active ?? true,
  });
  // The data the form was filled from: the row it was opened with, or what Load latest brought. Its version is sent.
  const [base, setBase] = useState(vendor);
  const form = useForm({ resolver: zodResolver(vendorSchema), defaultValues: toForm(vendor) });
  const reload = useReloadVendor(vendor?.id ?? '');
  const { locked, loading, loadLatest } = useLoadLatest(
    vendorKey(vendor?.id ?? ''),
    reload,
    ({ vendor: latest }) => {
      if (!latest) {
        toaster.info({ title: t('vendors.gone') });
        return onClose();
      }
      setBase(latest);
      form.reset(toForm(latest));
    },
    put.reset,
  );
  const latestProps = { locked, loadingLatest: loading, onLoadLatest: vendor ? () => void loadLatest() : undefined };
  const linked = !!base?.partbookCompanyId;
  const fieldError = useFieldError();
  const err = form.formState.errors;
  const [confirming, setConfirming] = useState(false);
  const mutation = vendor ? put : create;
  const formBody = (v: z.infer<typeof vendorSchema>, partbookCompanyId: string | null): VendorBody => ({
    name: v.name.trim(), aliases: v.aliases.split('\n').map((a) => a.trim()).filter(Boolean), defaultCurrency: v.currency,
    website: v.website.trim(), notes: v.notes, active: v.active, partbookCompanyId,
  });
  const unlink = form.handleSubmit((v) => {
    if (!base) return;
    put.mutate({ vendor: base, body: formBody(v, null) }, {
      onSuccess: () => { toaster.success({ title: t('vendors.unlinkedToast') }); onClose(); },
      onSettled: () => setConfirming(false),
    });
  });
  const submit = form.handleSubmit((v) => {
    const body = formBody(v, base?.partbookCompanyId ?? null);
    if (base) put.mutate({ vendor: base, body }, { onSuccess: onClose });
    else create.mutate(body, { onSuccess: onClose });
  });
  return (
    <>
      <Dialog.Body>
        <form id="vendor-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            {vendor && (linked || partbookEnabled) && (
              <Stack gap="2" align="start">
                {linked ? <StatusBadge tone="done">{t('vendors.partbookBadge')}</StatusBadge> : <StatusBadge tone="neutral">{t('vendors.notLinked')}</StatusBadge>}
                {linked && <Text fontSize="sm" color="fg.muted">{t('vendors.linkedNote')}</Text>}
              </Stack>
            )}
            <FormField label={t('vendors.name')} required errorText={fieldError(err.name)}><Input maxLength={200} disabled={linked} {...form.register('name')} /></FormField>
            <FormField label={t('vendors.aliases')} helperText={t('vendors.aliasesHelp')}>
              <Textarea autoresize rows={2} disabled={linked} {...form.register('aliases')} />
            </FormField>
            <Controller control={form.control} name="currency" render={({ field }) => (
              <SelectField label={t('vendors.currency')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} disabled={linked} options={currencies.length ? currencies : [baseCurrency]} />
            )} />
            <FormField label={t('vendors.website')} errorText={fieldError(err.website)}>
              <Input inputMode="url" disabled={linked} {...form.register('website')} />
            </FormField>
            <FormField label={t('vendors.notes')}><Textarea autoresize rows={2} {...form.register('notes')} /></FormField>
            {vendor && (
              <Controller control={form.control} name="active" render={({ field }) => (
                <Switch.Root size="sm" checked={field.value} onCheckedChange={(e) => field.onChange(e.checked)}>
                  <Switch.HiddenInput onBlur={field.onBlur} />
                  <Switch.Control />
                  <Switch.Label>{t('vendors.active')}</Switch.Label>
                </Switch.Root>
              )} />
            )}
            <ErrorAlert error={mutation.error} {...latestProps} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        {linked && <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>{t('vendors.unlink')}</Button>}
        <Button size="sm" type="submit" form="vendor-form" loading={mutation.isPending} disabled={locked}>{t('common:actions.save')}</Button>
      </DialogFooter>
      <AppDialog open={confirming} onClose={() => setConfirming(false)} size="sm" title={t('vendors.unlinkTitle')}>
        <Dialog.Body>
          <Stack gap="2">
            <Text>{t('vendors.unlinkBody')}</Text>
            <Text color="fg.muted">{t('vendors.unlinkSync')}</Text>
            <ErrorAlert error={put.error} {...latestProps} />
          </Stack>
        </Dialog.Body>
        <DialogFooter>
          <Button size="sm" loading={put.isPending} disabled={locked} onClick={unlink}>{t('vendors.unlink')}</Button>
        </DialogFooter>
      </AppDialog>
    </>
  );
}

/** Create or edit a vendor; deactivate instead of deleting. */
export function VendorModal({ open, vendor, onClose }: { open: boolean; vendor: Vendor | null; onClose: () => void }) {
  const { t } = useTranslation('admin');
  // Closing the dialog releases a conflict lock.
  const close = () => {
    if (vendor) unlockConflict(vendorKey(vendor.id));
    onClose();
  };
  return (
    <AppDialog open={open} onClose={close} title={vendor ? t('vendors.edit') : t('vendors.create')}>
      <Inner vendor={vendor} onClose={close} />
    </AppDialog>
  );
}
