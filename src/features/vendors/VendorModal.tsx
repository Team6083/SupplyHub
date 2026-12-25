import { Button, Dialog, Input, Stack, Switch, Text, Textarea } from '@chakra-ui/react';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useMeta } from '../../api/procurementHub/meta';
import { usePutVendor, useReloadVendor, type VendorBody } from '../../api/procurementHub/vendors';
import { vendorKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import type { Vendor } from '../../api/procurementHub/types';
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

function Inner({ vendor, onClose }: { vendor: Vendor; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const meta = useMeta();
  const put = usePutVendor();
  const baseCurrency = meta.data?.baseCurrency ?? '';
  const currencies = meta.data?.supportedCurrencies ?? [];
  // A linked vendor's website comes from its company and is not edited, so the form does not check it.
  const toForm = (v: Vendor) => ({
    name: v.name, aliases: v.aliases.join('\n'), currency: v.defaultCurrency,
    website: v.partbookCompanyId ? '' : v.website, notes: v.notes, active: v.active,
  });
  // The data the form was filled from: the row it was opened with, or what Load latest brought. Its version is sent.
  const [base, setBase] = useState(vendor);
  const form = useForm({ resolver: zodResolver(vendorSchema), defaultValues: toForm(vendor) });
  const reload = useReloadVendor(vendor.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    vendorKey(vendor.id),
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
  const latestProps = { locked, loadingLatest: loading, onLoadLatest: () => void loadLatest() };
  const linked = !!base.partbookCompanyId;
  const fieldError = useFieldError();
  const err = form.formState.errors;
  const [confirming, setConfirming] = useState(false);
  // Every field is sent; those of the company's record as they are.
  const formBody = (v: z.infer<typeof vendorSchema>, partbookCompanyId: string | null): VendorBody => ({
    ...(linked
      ? { name: base.name, aliases: base.aliases, defaultCurrency: base.defaultCurrency, website: base.website }
      : { name: v.name.trim(), aliases: v.aliases.split('\n').map((a) => a.trim()).filter(Boolean), defaultCurrency: v.currency, website: v.website.trim() }),
    notes: v.notes, active: v.active, partbookCompanyId,
  });
  const unlink = form.handleSubmit((v) => {
    put.mutate({ vendor: base, body: formBody(v, null) }, {
      onSuccess: () => { toaster.success({ title: t('vendors.unlinkedToast') }); onClose(); },
      onSettled: () => setConfirming(false),
    });
  });
  const submit = form.handleSubmit((v) => {
    put.mutate({ vendor: base, body: formBody(v, base.partbookCompanyId) }, { onSuccess: onClose });
  });
  return (
    <>
      <Dialog.Body>
        <form id="vendor-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            {!linked && (
              <>
                <FormField label={t('vendors.name')} required errorText={fieldError(err.name)}><Input maxLength={200} {...form.register('name')} /></FormField>
                <FormField label={t('vendors.aliases')} helperText={t('vendors.aliasesHelp')}>
                  <Textarea autoresize rows={2} {...form.register('aliases')} />
                </FormField>
                <Controller control={form.control} name="currency" render={({ field }) => (
                  <SelectField label={t('vendors.currency')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} options={currencies.length ? currencies : [baseCurrency]} />
                )} />
                <FormField label={t('vendors.website')} errorText={fieldError(err.website)}>
                  <Input inputMode="url" {...form.register('website')} />
                </FormField>
              </>
            )}
            <FormField label={t('vendors.notes')}><Textarea autoresize rows={2} {...form.register('notes')} /></FormField>
            <Controller control={form.control} name="active" render={({ field }) => (
              <Switch.Root size="sm" checked={field.value} onCheckedChange={(e) => field.onChange(e.checked)}>
                <Switch.HiddenInput onBlur={field.onBlur} />
                <Switch.Control />
                <Switch.Label>{t('vendors.active')}</Switch.Label>
              </Switch.Root>
            )} />
            <ErrorAlert error={put.error} {...latestProps} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        {linked && <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>{t('vendors.unlink')}</Button>}
        <Button size="sm" type="submit" form="vendor-form" loading={put.isPending} disabled={locked}>{t('common:actions.save')}</Button>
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

/**
 * Edits a vendor (deactivate instead of deleting); open while `vendor` is set. Of a vendor linked to a company only the
 * purchasing fields are edited; the rest is the company's.
 */
export function VendorModal({ vendor, onClose }: { vendor: Vendor | null; onClose: () => void }) {
  const { t } = useTranslation('admin');
  // Closing the dialog releases a conflict lock.
  const close = () => {
    if (vendor) unlockConflict(vendorKey(vendor.id));
    onClose();
  };
  return (
    <AppDialog open={!!vendor} onClose={close} title={vendor?.partbookCompanyId ? t('vendors.settings') : t('vendors.edit')}>
      {vendor && <Inner vendor={vendor} onClose={close} />}
    </AppDialog>
  );
}
