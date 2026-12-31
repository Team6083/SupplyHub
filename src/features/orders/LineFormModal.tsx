import { Button, Dialog, Input, SimpleGrid, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type RefObject } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useAddLine, usePutLine } from '../../api/procurementHub/vendorOrders';
import { useVendors } from '../../api/procurementHub/vendors';
import type { TeamSummary, VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { useBackendAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { amountText, positiveInt, requiredText, useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { FillOffer } from '../catalog/FillOffer';
import type { Field } from '../catalog/fillRule';
import { PackNote } from '../catalog/PackNote';
import { MAX_UNITS_PER_PACK } from '../catalog/partDetails';
import { currencyFractionDigits } from '../money';
import { LinePartSearch } from './LinePartSearch';
import { useLinePartFill } from './useLinePartFill';
import { useOrderLock, useReleaseOnClose, useReportError } from './useOrderLock';

interface Props {
  order: VendorOrder;
  teams: TeamSummary[];
  /** The line to edit, or null to add a standalone line. */
  line: VendorOrderLine | null;
  open: boolean;
  onClose: () => void;
}

const packSizeText = positiveInt('purchasing:line.unitsPerPackInvalid')
  .refine((v) => Number(v) <= MAX_UNITS_PER_PACK, 'purchasing:line.unitsPerPackInvalid');

/** A placed order needs a price on every line; a draft may leave it empty. */
const lineSchema = (currency: string, placed: boolean) => z.object({
  teamId: requiredText(),
  name: requiredText(),
  sku: z.string(),
  quantity: positiveInt('purchasing:line.quantityInvalid'),
  unitsPerPack: packSizeText,
  price: amountText({ digits: currencyFractionDigits(currency) }, !placed),
});

const toForm = (line: VendorOrderLine | null) => ({
  teamId: line?.teamId ?? '', name: line?.name ?? '', sku: line?.sku ?? '', quantity: String(line?.quantity ?? 1), unitsPerPack: String(line?.unitsPerPack ?? 1),
  price: line?.unitPrice ?? '',
});

function Form({ order: opened, teams, line: openedLine, onClose, errorRef }: Omit<Props, 'open'> & { errorRef: RefObject<unknown> }) {
  const { t } = useTranslation('purchasing');
  // What the form was filled from (its version is sent): as it was on opening, or what Load latest brought.
  const [{ order, line }, setBase] = useState({ order: opened, line: openedLine });
  const add = useAddLine(order.id);
  const put = usePutLine(order.id);
  const placed = order.status === 'placed';
  const linked = !!line?.itemId;
  const mutation = line ? put : add;
  const vendors = useVendors(true);
  const catalog = useBackendAccess('partbook').status === 'granted';
  // The catalog knows this vendor's products only when the vendor is linked to a company.
  const companyId = vendors.data?.find((v) => v.id === order.vendorId)?.partbookCompanyId;
  const form = useForm({
    resolver: zodResolver(lineSchema(order.currency, placed)),
    defaultValues: toForm(line),
  });
  const partFill = useLinePartFill(form, order.currency);
  const sku = useWatch({ control: form.control, name: 'sku' });
  // The item units the line stands for: shown so that a quantity left in item units does not get multiplied unnoticed.
  const [quantity, size] = useWatch({ control: form.control, name: ['quantity', 'unitsPerPack'] });
  const packs = packSizeText.safeParse(size).success && positiveInt().safeParse(quantity).success && Number(size) > 1
    ? { quantity: Number(quantity), size: Number(size), total: Number(quantity) * Number(size) }
    : null;
  // Editing: the line's current values replace the input. A new line has none to take, so what was typed stays.
  const lock = useOrderLock(order.id, (latest) => {
    const now = line && latest.lines.find((l) => l.id === line.id);
    setBase({ order: latest, line: now ?? line });
    if (now) form.reset(toForm(now));
  }, mutation.reset);
  useReportError(errorRef, mutation.error);
  const fieldError = useFieldError();
  const err = form.formState.errors;
  const submit = form.handleSubmit((v) => {
    const body = { teamId: v.teamId, name: v.name.trim(), sku: v.sku.trim(), quantity: Number(v.quantity), unitsPerPack: Number(v.unitsPerPack), unitPrice: v.price.trim() || null };
    if (lock.locked) return;
    if (line) put.mutate({ line, body, version: order.version }, { onSuccess: onClose });
    else add.mutate({ ...body, version: order.version }, { onSuccess: onClose });
  });

  const offered = (field: Field) => (
    <FillOffer offer={partFill.offer(field)} onUse={(o) => {
      partFill.take(o);
      // To the field the click has changed: the button may be gone.
      if (o.field === 'name' || o.field === 'sku' || o.field === 'unitsPerPack' || o.field === 'price') form.setFocus(o.field);
    }} />
  );

  return (
    <>
      <Dialog.Body>
        <form id="line-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            {!openedLine && catalog && companyId && <LinePartSearch companyId={companyId} fill={partFill} form={form} />}
            <Controller control={form.control} name="teamId" render={({ field }) => (
              <SelectField
                label={t('line.team')} required name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur}
                placeholder={t('line.chooseTeam')} disabled={placed || linked} errorText={fieldError(err.teamId)}
                options={teams.map((x) => ({ value: x.id, label: x.name }))}
              />
            )} />
            <Stack gap="1">
              <FormField label={t('line.name')} required errorText={fieldError(err.name)}><Input {...form.register('name')} /></FormField>
              {offered('name')}
            </Stack>
            <Stack gap="1">
              <FormField label={t('line.sku')}><Input {...form.register('sku')} /></FormField>
              {offered('sku')}
            </Stack>
            {/* The two that multiply share a row, also on a phone; the price has its own below them. */}
            <Stack gap="1">
              <SimpleGrid columns={2} gap="3" alignItems="start">
                <FormField label={t('line.quantity')} required errorText={fieldError(err.quantity)} disabled={placed}>
                  <Input inputMode="numeric" {...form.register('quantity')} />
                </FormField>
                <Stack gap="1" minW="0">
                  <FormField label={t('line.unitsPerPack')} helperText={t('line.unitsPerPackHelp')} required errorText={fieldError(err.unitsPerPack)} disabled={placed}>
                    <Input inputMode="numeric" {...form.register('unitsPerPack')} />
                  </FormField>
                  {offered('unitsPerPack')}
                </Stack>
              </SimpleGrid>
              {packs && <Text textStyle="sm" color="fg.muted">{t('line.packTotal', packs)}</Text>}
              <PackNote picked={partFill.picked} sku={sku} />
            </Stack>
            <Stack gap="1">
              <FormField label={t('line.unitPrice', { currency: order.currency })} required={placed} errorText={fieldError(err.price)}>
                <Input inputMode="decimal" {...form.register('price')} />
              </FormField>
              {offered('price')}
            </Stack>
            <ErrorAlert error={mutation.error} {...lock} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="line-form" loading={mutation.isPending} disabled={lock.locked}>{t('common:actions.save')}</Button>
      </DialogFooter>
    </>
  );
}

/** Add a standalone line to a draft order, or edit a line (after placing: name, SKU and price only). */
export function LineFormModal({ open, onClose, ...rest }: Props) {
  const { t } = useTranslation('purchasing');
  const { error, close } = useReleaseOnClose(rest.order.id, onClose);
  return (
    <AppDialog open={open} onClose={close} title={rest.line ? t('line.edit') : t('line.add')}>
      <Form onClose={onClose} errorRef={error} {...rest} />
    </AppDialog>
  );
}
