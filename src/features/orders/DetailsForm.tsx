import { Box, Button, Card, Checkbox, CheckboxGroup, Fieldset, HStack, Input, SimpleGrid, Stack, Text, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster, TitleBar } from '@team6083/ui';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useBaseCurrency } from '../../api/procurementHub/meta';
import { z } from 'zod';
import { usePutOrder, type OrderBody } from '../../api/procurementHub/vendorOrders';
import type { Vendor, VendorOrder } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { useRoleHolders } from '../../api/procurementHub/members';
import { validateAmount } from '../money';
import { personName } from '../people';
import { BuyerPicker } from './BuyerPicker';
import { useOrderLock } from './useOrderLock';

const detailsSchema = (baseDigits: number) =>
  z.object({
    vendorId: z.string(),
    currency: z.string(),
    owners: z.array(z.string()),
    buyers: z.array(z.string()),
    externalNo: z.string(),
    delivery: z.string(),
    note: z.string(),
    charged: z.string(),
  }).superRefine((v, ctx) => {
    if (!v.charged.trim()) return;
    const e = validateAmount(v.charged, { digits: baseDigits });
    if (e) ctx.addIssue({ code: 'custom', path: ['charged'], message: `purchasing:amount.${e}` });
  });
type Details = z.infer<ReturnType<typeof detailsSchema>>;

const toForm = (o: VendorOrder): Details => ({
  vendorId: o.vendorId, currency: o.currency, owners: o.owners.map((x) => x.id), buyers: o.buyers.map((x) => x.id), externalNo: o.externalOrderNo, delivery: o.expectedDeliveryDate, note: o.paymentNote,
  charged: o.chargedAmountBase ?? '',
});

const toBody = (v: Details): OrderBody => ({
  vendorId: v.vendorId, currency: v.currency, ownerIds: v.owners, buyerIds: v.buyers, externalOrderNo: v.externalNo.trim(),
  chargedAmountBase: v.charged.trim() || null, expectedDeliveryDate: v.delivery, paymentNote: v.note.trim(),
});

/**
 * A buyer's save: what they may not change goes as the order stores it (the server refuses a different value, and an
 * omitted one is cleared), and the buyers are left out.
 */
const toBuyerBody = (v: Details, stored: VendorOrder): OrderBody => {
  const body = toBody(v);
  delete body.buyerIds;
  return {
    ...body, vendorId: stored.vendorId, currency: stored.currency, ownerIds: stored.owners.map((x) => x.id),
    ...(stored.status === 'draft' ? { chargedAmountBase: stored.chargedAmountBase } : {}),
  };
};

interface Props {
  order: VendorOrder;
  vendors: Vendor[];
  supported: string[];
  baseDigits: number;
  headingAs?: 'h2' | 'h3';
  /** Whether the form holds edits that are not saved. */
  onDirtyChange?: (dirty: boolean) => void;
  /** A buyer who is not a purchaser: only the ordering and payment fields. */
  buyerOnly?: boolean;
  /** Set when the view is inside a dialog. */
  inDialog?: boolean;
}

/**
 * The editable order fields: vendor order number, the amount actually
 * charged, delivery date and note, and for purchasers the vendor, currency, owners and buyers. PUT replaces them all,
 * so the form always sends the whole set.
 *
 * The form works from a snapshot of the order, whose version it sends. A newer order replaces the snapshot while
 * nothing is typed, or when these fields did not change (a line edit, say). When they did change under typed input,
 * the input is kept and saving is off until Load latest replaces it, as after a conflict.
 */
export function DetailsForm({ order, vendors, supported, baseDigits, headingAs = 'h2', onDirtyChange, buyerOnly = false, inDialog = false }: Props) {
  const { t } = useTranslation('purchasing');
  const baseCurrency = useBaseCurrency();
  const put = usePutOrder(order.id);
  const purchasers = useRoleHolders('purchaser', !buyerOnly).data ?? [];
  // Candidates are the current purchasers; an owner who lost the role stays listed so saving does not drop them.
  const ownerOptions = [
    ...purchasers.map((u) => ({ value: u.id, label: personName(u) })),
    ...order.owners.filter((o) => !purchasers.some((u) => u.id === o.id)).map((o) => ({ value: o.id, label: o.isPurchaser ? personName(o) : `${personName(o)} (${t('details.noLongerPurchaser')})` })),
  ];
  const draft = order.status === 'draft';
  const [base, setBase] = useState(order);
  const form = useForm({ resolver: zodResolver(detailsSchema(baseDigits)), defaultValues: toForm(order) });
  const lock = useOrderLock(order.id, (latest) => {
    setBase(latest);
    form.reset(toForm(latest));
  }, put.reset);
  const dirty = form.formState.isDirty;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  const newer = order.version > base.version && !put.isPending;
  const sameFields = JSON.stringify(toForm(order)) === JSON.stringify(toForm(base));
  const outdated = newer && dirty && !sameFields;
  if (!lock.locked && newer && !outdated) setBase(order);
  const resetPut = put.reset;
  useEffect(() => {
    // A new snapshot: an untouched form shows it (typed input equals it in these fields, or was saved).
    if (!form.formState.isDirty) form.reset(toForm(base));
    resetPut();
  }, [base, form, resetPut]);
  const locked = lock.locked || outdated;
  const fieldError = useFieldError();
  const err = form.formState.errors;

  const submit = form.handleSubmit((v) => {
    if (locked) return;
    // Once the order is no longer a draft these two cannot change, and there is no field to see them in.
    const body = buyerOnly ? toBuyerBody(v, base) : draft ? toBody(v) : { ...toBody(v), vendorId: order.vendorId, currency: order.currency };
    put.mutate({ ...body, version: base.version }, {
      onSuccess: (saved) => {
        setBase(saved);
        // What was typed while the save was on its way stays, as unsaved input.
        const now = form.getValues();
        form.reset(toForm(saved));
        for (const key of Object.keys(now) as (keyof Details)[]) {
          if (JSON.stringify(now[key]) !== JSON.stringify(v[key])) form.setValue(key, now[key], { shouldDirty: true });
        }
        toaster.success({ title: t('details.saved') });
      },
    });
  });
  return (
    <Stack gap="2">
      <TitleBar level={headingAs === 'h3' ? 4 : 2} title={t('details.title')} />
      <Card.Root size="sm">
        <Card.Body>
          <form onSubmit={submit} noValidate>
            <Stack gap="3">
              {draft && !buyerOnly && (
                <SimpleGrid columns={{ base: 1, sm: 2 }} gap="3">
                  <Controller control={form.control} name="vendorId" render={({ field }) => (
                    <SelectField
                      label={t('details.vendor')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
                      options={vendors.filter((v) => v.active || v.id === order.vendorId).map((v) => ({ value: v.id, label: v.name }))}
                    />
                  )} />
                  <Controller control={form.control} name="currency" render={({ field }) => (
                    <SelectField label={t('details.currency')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur} options={supported} />
                  )} />
                </SimpleGrid>
              )}
              {!buyerOnly && (
                <>
                  <Controller control={form.control} name="owners" render={({ field }) => (
                    <Fieldset.Root>
                      <Fieldset.Legend textStyle="sm" fontWeight="medium">{t('details.owners')}</Fieldset.Legend>
                      <CheckboxGroup value={field.value} onValueChange={field.onChange}>
                        <Box maxH="40" overflowY="auto" borderWidth="1px" rounded="md" px="3" py="2">
                          {ownerOptions.length === 0 && <Text textStyle="sm" color="fg.muted">{t('details.noOwners')}</Text>}
                          <Stack gap="1.5">
                            {ownerOptions.map((o) => (
                              <Checkbox.Root key={o.value} value={o.value} size="sm">
                                <Checkbox.HiddenInput />
                                <Checkbox.Control />
                                <Checkbox.Label>{o.label}</Checkbox.Label>
                              </Checkbox.Root>
                            ))}
                          </Stack>
                        </Box>
                      </CheckboxGroup>
                    </Fieldset.Root>
                  )} />
                  <Controller control={form.control} name="buyers" render={({ field }) => (
                    <BuyerPicker value={field.value} onChange={field.onChange} known={order.buyers} inDialog={inDialog} />
                  )} />
                </>
              )}
              <SimpleGrid columns={{ base: 1, sm: 2 }} gap="3">
                <FormField label={t('details.externalNo')}><Input {...form.register('externalNo')} /></FormField>
                <FormField label={t('details.delivery')}><Input type="date" {...form.register('delivery')} /></FormField>
              </SimpleGrid>
              {!(buyerOnly && draft) && (
                <FormField label={t('details.charged', { currency: baseCurrency })} helperText={t('details.chargedHelp')} errorText={fieldError(err.charged)}>
                  <Input inputMode="decimal" {...form.register('charged')} />
                </FormField>
              )}
              <FormField label={t('details.paymentNote')}><Textarea autoresize rows={2} {...form.register('note')} /></FormField>
              <ErrorAlert error={put.error} {...lock} locked={locked} />
              <HStack justify="flex-end">
                <Button size="sm" type="submit" loading={put.isPending} disabled={locked}>{t('common:actions.save')}</Button>
              </HStack>
            </Stack>
          </form>
        </Card.Body>
      </Card.Root>
    </Stack>
  );
}
