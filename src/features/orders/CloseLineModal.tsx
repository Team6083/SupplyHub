import { Button, Dialog, Stack, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type RefObject } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useBaseCurrency } from '../../api/procurementHub/meta';
import { z } from 'zod';
import { useCloseLine } from '../../api/procurementHub/vendorOrders';
import type { VendorOrderLine } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { requiredText, useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { RefundFields, checkRefundAmount, refundBody, refundDefaults, refundShape } from './RefundFields';
import { useOrderLock, useReleaseOnClose, useReportError } from './useOrderLock';

const closeSchema = (baseDigits: number) => z.object({
  type: z.enum(['short_accepted', 'not_obtained']),
  reason: requiredText(),
  ...refundShape(baseDigits),
}).superRefine(checkRefundAmount);

function Form({ orderId, version: openedVersion, line: openedLine, baseDigits, onClose, errorRef }: { orderId: string; version: number; line: VendorOrderLine; baseDigits: number; onClose: () => void; errorRef: RefObject<unknown> }) {
  // The order version and line the user is acting on: as on opening, or what Load latest brought.
  const [{ version, line }, setBase] = useState({ version: openedVersion, line: openedLine });
  const { t } = useTranslation('purchasing');
  const baseCurrency = useBaseCurrency();
  const close = useCloseLine(orderId);
  const form = useForm({ resolver: zodResolver(closeSchema(baseDigits)), defaultValues: { type: 'short_accepted' as const, reason: '', ...refundDefaults(baseCurrency) } });
  const refundCurrency = useWatch({ control: form.control, name: 'refundCurrency' });
  const fieldError = useFieldError();
  const err = form.formState.errors;
  // The input is all new (nothing of it comes from the line), so it stays.
  const lock = useOrderLock(orderId, (latest) => setBase({ version: latest.version, line: latest.lines.find((l) => l.id === line.id) ?? line }), close.reset);
  useReportError(errorRef, close.error);
  const submit = form.handleSubmit((v) => {
    if (lock.locked) return;
    close.mutate({ version, line, type: v.type, reason: v.reason.trim(), refund: refundBody(v, baseCurrency) }, { onSuccess: onClose });
  });
  return (
    <>
      <Dialog.Body>
        <form id="close-line-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            <Controller control={form.control} name="type" render={({ field }) => (
              <SelectField
                label={t('close.type')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
                options={[{ value: 'short_accepted', label: t('close.short_accepted') }, { value: 'not_obtained', label: t('close.not_obtained') }]}
              />
            )} />
            <FormField label={t('undo.reason')} required errorText={fieldError(err.reason)}>
              <Textarea autoresize rows={2} {...form.register('reason')} />
            </FormField>
            <FormProvider {...form}>
              <RefundFields currency={refundCurrency} baseCurrency={baseCurrency} />
            </FormProvider>
            <ErrorAlert error={close.error} {...lock} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="close-line-form" colorPalette="red" loading={close.isPending} disabled={lock.locked}>{t('close.confirm')}</Button>
      </DialogFooter>
    </>
  );
}

/** Close the missing quantity of a short line (accept the shortage or cancel the rest), optionally with a refund. */
export function CloseLineModal({ orderId, version, line, baseDigits, onClose }: { orderId: string; version: number; line: VendorOrderLine | null; baseDigits: number; onClose: () => void }) {
  const { t } = useTranslation('purchasing');
  const dialog = useReleaseOnClose(orderId, onClose);
  return (
    <AppDialog open={!!line} onClose={dialog.close} title={t('close.title')}>
      {line && <Form orderId={orderId} version={version} line={line} baseDigits={baseDigits} onClose={onClose} errorRef={dialog.error} />}
    </AppDialog>
  );
}
