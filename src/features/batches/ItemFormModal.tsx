import { Alert, Button, Dialog, Group, IconButton, Input, GridItem, Menu, NativeSelect, Portal, SimpleGrid, Stack, Text, Textarea } from '@chakra-ui/react';
import { toaster } from '@team6083/ui';
import { useState, type ClipboardEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LuChevronDown, LuSave } from 'react-icons/lu';
import { useAddItem, useItemAction, usePutItem, useReloadItems } from '../../api/procurementHub/batches';
import { errorMessage } from '../../api/errors';
import { useVendors } from '../../api/procurementHub/vendors';
import { useMeta } from '../../api/procurementHub/meta';
import { itemKey } from '../../api/procurementHub/recordKeys';
import { useBackendAccess } from '../../auth/useAccess';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import type { BatchItem as Item } from '../../api/procurementHub/batches';
import type { Batch, Team } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { FillStatus } from '../catalog/FillStatus';
import { FillOffer } from '../catalog/FillOffer';
import type { Field } from '../catalog/fillRule';
import { PackNote } from '../catalog/PackNote';
import { closestPriority, offeredPriorities, priorityLabel } from '../teams/priority';
import { isEditedSinceReturn } from './rules';
import { NeededByInput } from './NeededByInput';
import { emptyItemForm, makeItemFormSchema, itemToForm, safeHttpUrl, toItemRequest, type ItemForm } from './itemForm';
import { ProductFinder } from './ProductFinder';
import { LOOKUP_PROVIDER } from './productLookup';
import { useProductFill } from './useProductFill';

/** The input of each field that can take the focus; a listed vendor's select cannot be given it. */
const FOCUS = { name: 'name', sku: 'sku', productUrl: 'productUrl', price: 'unitPrice' } as const;

interface Props {
  open: boolean;
  onClose: () => void;
  batch: Batch;
  team: Team | undefined;
  /** Caller's default subgroup in this team (used for new items). */
  defaultSubgroupId: string;
  item?: Item;
  /** A withdrawn item whose content prefills a new item (copy as new item). */
  prefill?: Item;
  /** A returned item the new item relates to: sent as relatedItemId. */
  relatedTo?: Item;
  /** The edited item is returned to its requester in a batch under review: offer "save and resubmit". */
  resubmittable?: boolean;
  /** Team admins may leave the purpose empty; for other members it is required, unless the edited item has none. */
  purposeOptional?: boolean;
  /** Called after an existing item was saved. */
  onSaved?: (saved: Item) => void;
}

function Inner({ onClose, batch, team, defaultSubgroupId, item: opened, prefill, relatedTo, resubmittable, purposeOptional: mayOmitPurpose = false, onSaved }: Omit<Props, 'open'>) {
  // The edited item as the form was filled from it (whose version is sent): as opened, saved, or what Load latest brought.
  const [item, setItem] = useState(opened);
  const purposeOptional = mayOmitPurpose || item?.purpose === '';
  const { t } = useTranslation('batches');
  const meta = useMeta();
  const vendors = useVendors(true);
  const add = useAddItem(batch.id);
  const patch = usePutItem();
  const resubmit = useItemAction();
  const currencies = meta.data?.supportedCurrencies ?? [];
  const base = meta.data?.baseCurrency ?? currencies[0] ?? '';
  const isActive = (subgroupId: string) => !!team?.subgroups.some((g) => g.id === subgroupId && g.active);
  const activeDefault = isActive(defaultSubgroupId) ? defaultSubgroupId : '';
  const copied = prefill && itemToForm(prefill);
  // A copy does not take over an inactive subgroup: the server refuses it.
  const fresh = copied ? { ...copied, subgroupId: isActive(copied.subgroupId) ? copied.subgroupId : '' } : emptyItemForm(base, activeDefault);
  const form = useForm<ItemForm>({
    resolver: zodResolver(makeItemFormSchema(purposeOptional)),
    defaultValues: item ? itemToForm(item) : { ...fresh, priority: closestPriority(team?.enabledPriorities, fresh.priority) },
  });
  const vendorChoice = useWatch({ control: form.control, name: 'vendorId' });
  const subgroupChoice = useWatch({ control: form.control, name: 'subgroupId' });
  const lookupEnabled = meta.data?.lookupEnabled === true;
  const catalog = useBackendAccess('partbook').status === 'granted';
  const fill = useProductFill({ form, currencies, baseCurrency: base, vendors: vendors.data ?? [], lookupEnabled, catalog, prefilled: !!(opened || prefill) });
  const skuValue = useWatch({ control: form.control, name: 'sku' });
  const priceValue = useWatch({ control: form.control, name: 'unitPrice' });
  const reloadItems = useReloadItems(batch.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    itemKey(opened?.id ?? ''),
    async () => {
      const list = await reloadItems();
      return list && { item: list.find((i) => i.id === opened?.id) };
    },
    ({ item: latest }) => {
      if (!latest) {
        toaster.info({ title: t('item.gone') });
        return onClose();
      }
      setItem(latest);
      form.reset(itemToForm(latest));
      fill.restart();
    },
    () => {
      patch.reset();
      resubmit.reset();
    },
  );
  const err = form.formState.errors;
  const fieldError = useFieldError();
  const mutation = item ? patch : add;
  const busy = mutation.isPending || resubmit.isPending;
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  // A returned item can only be resubmitted once it was edited after the return (the server refuses otherwise).
  const needsEdit = !!(item && resubmittable && !isEditedSinceReturn(item) && !form.formState.isDirty);
  const label = (k: string) => priorityLabel(team?.priorityLabels, k as '1', (x) => t(`teams:priority.default.${x}`));
  // Find first: a new item starts with just a search box; product fields stay in form state while hidden.
  const findFirst = (lookupEnabled || catalog) && !item && !prefill;
  const showProduct = !findFirst || fill.expanded;
  const onUrlPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text').trim();
    if (!lookupEnabled || !safeHttpUrl(text)) return;
    // The lookup writes the URL into an empty URL field itself: pasting it too would double it there, or put it into
    // whatever has the focus once the search box is gone.
    if (!form.getValues('productUrl').trim()) e.preventDefault();
    void fill.runLookup(text);
  };
  const offered = (field: Field) => (
    <FillOffer offer={fill.offer(field)} onUse={(o) => {
      fill.take(o);
      // To the field the click has changed: the button may be gone.
      if (o.field === 'vendor') {
        if (o.value.id === 'other') form.setFocus('vendorName');
      } else if (o.field !== 'gtin' && o.field !== 'unitsPerPack') form.setFocus(FOCUS[o.field]);
    }} />
  );
  const submitWith = (andResubmit: boolean) => form.handleSubmit((v) => {
    const body = { ...toItemRequest(v), ...(!item && relatedTo ? { relatedItemId: relatedTo.id } : {}), ...(!item && fill.lookupFields.length > 0 ? { autoFilledFields: fill.lookupFields, lookupProvider: LOOKUP_PROVIDER } : {}) };
    if (item) {
      patch.mutate({ item, body }, {
        onSuccess: (saved) => {
          setItem(saved);
          onSaved?.(saved);
          if (andResubmit) resubmit.mutate({ item: saved, action: 'resubmit' }, { onSuccess: onClose });
          else onClose();
        },
      });
    }
    else add.mutate(body, { onSuccess: onClose });
  }, fill.expand);
  // For a returned item the main button saves and resubmits; plain save is in the menu beside it.
  const submit = submitWith(!!(item && resubmittable));
  const subgroups = (team?.subgroups ?? []).filter((g) => g.active || g.id === item?.subgroupId);
  const inactiveChosen = subgroups.some((g) => g.id === subgroupChoice && !g.active);
  // Inactive vendors are offered only to an item that already has one.
  const offeredVendors = (vendors.data ?? []).filter((v) => v.active || v.id === (item ?? prefill)?.vendorId);
  const named = (name: string, active: boolean) => (active ? name : t('item.inactive', { name }));
  return (
    <>
      <Dialog.Body>
        <form id="item-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            {findFirst && !fill.expanded && <ProductFinder fill={fill} lookupEnabled={lookupEnabled} catalog={catalog} onPaste={onUrlPaste} />}
            <FillStatus state={fill.status} priceMissing={!priceValue.trim()} />
            {showProduct && (
              <>
                <Stack gap="1">
                  <FormField label={t('item.name')} required errorText={fieldError(err.name)}>
                    <Input {...form.register('name')} />
                  </FormField>
                  {offered('name')}
                </Stack>
                <Stack gap="1">
                  <FormField label={t('item.productUrl')} helperText={lookupEnabled && !fill.status ? t('lookup.help') : undefined} errorText={fieldError(err.productUrl)}>
                    {lookupEnabled ? (
                      <Group attached w="full">
                        <Input flex="1" type="url" placeholder="https://" onPaste={onUrlPaste} {...form.register('productUrl')} />
                        <Button type="button" size="sm" h="auto" alignSelf="stretch" variant="outline" disabled={fill.busy}
                          onClick={() => void fill.runLookup(form.getValues('productUrl') || form.getValues('sku'))}>
                          {t('lookup.action')}
                        </Button>
                      </Group>
                    ) : (
                      <Input type="url" placeholder="https://" {...form.register('productUrl')} />
                    )}
                  </FormField>
                  {offered('productUrl')}
                </Stack>
                {/* In the full-size dialog vendor, SKU and price share a row (the price keeps a little more room for its currency); below, the vendor has its own. */}
                <SimpleGrid templateColumns={{ base: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', md: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.3fr)' }} gap="3">
                  <Stack gap="1" minW="0" gridColumn={{ sm: 'span 2', md: 'auto' }}>
                    <Controller control={form.control} name="vendorId" render={({ field }) => (
                      <SelectField label={t('item.vendor')} placeholder={t('item.noVendor')} name={field.name} value={field.value} onBlur={field.onBlur}
                        // Choosing a listed vendor fills in its default currency (still changeable afterwards).
                        onChange={(id) => {
                          field.onChange(id);
                          const currency = vendors.data?.find((v) => v.id === id)?.defaultCurrency;
                          if (currency && currencies.includes(currency)) form.setValue('currency', currency, { shouldDirty: true });
                        }}
                        options={[...offeredVendors.map((v) => ({ value: v.id, label: named(v.name, v.active) })), { value: 'other', label: t('item.vendorOther') }]} />
                    )} />
                    {offered('vendor')}
                  </Stack>
                  <Stack gap="1" minW="0">
                    <FormField label={t('item.sku')}>
                      <Input {...form.register('sku')} />
                    </FormField>
                    {offered('sku')}
                  </Stack>
                  <Stack gap="1" minW="0">
                    {/* Price and currency read as one input: the currency is the price's end addon. */}
                    <FormField label={t('item.unitPrice')} required errorText={fieldError(err.unitPrice) ?? fieldError(err.currency)}>
                      <Group attached w="full">
                        <Input flex="1" inputMode="decimal" {...form.register('unitPrice')} />
                        <Controller control={form.control} name="currency" render={({ field }) => (
                          <NativeSelect.Root width="auto" invalid={!!err.currency}>
                            <NativeSelect.Field
                              aria-label={t('item.currency')}
                              borderLeftRadius="0"
                              name={field.name}
                              value={field.value}
                              onChange={(e) => field.onChange(e.currentTarget.value)}
                              onBlur={field.onBlur}
                            >
                              {!field.value && <option value="" />}
                              {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
                            </NativeSelect.Field>
                            <NativeSelect.Indicator />
                          </NativeSelect.Root>
                        )} />
                      </Group>
                    </FormField>
                    {offered('price')}
                  </Stack>
                  {vendorChoice === 'other' && (
                    <GridItem colSpan={{ base: 1, sm: 2, md: 3 }}>
                      <FormField label={t('item.vendorOtherName')}>
                        <Input {...form.register('vendorName')} />
                      </FormField>
                    </GridItem>
                  )}
                </SimpleGrid>
              </>
            )}
            {showProduct && fill.picked?.noSupplier && <Text textStyle="sm" color="fg.muted">{t('common:partSearch.noSupplier')}</Text>}
            {lookupEnabled && fill.error != null && (
              <Alert.Root status="warning" role="status">
                <Alert.Indicator />
                <Alert.Content><Alert.Description>{errorMessage(t, fill.error)}</Alert.Description></Alert.Content>
              </Alert.Root>
            )}
            <FormField label={t('item.purpose')} required={!purposeOptional} errorText={fieldError(err.purpose)}>
              <Textarea autoresize rows={2} {...form.register('purpose')} />
            </FormField>
            {/* Quantity and date share a row at every width (the date needs more of a phone's); priority and subgroup do from `sm` up. */}
            <SimpleGrid templateColumns={{ base: 'minmax(0, 2fr) minmax(0, 3fr)', sm: 'repeat(2, minmax(0, 1fr))' }} gap="3">
              <FormField label={t('item.quantity')} required errorText={fieldError(err.quantity)}>
                <Input inputMode="numeric" {...form.register('quantity')} />
              </FormField>
              <FormField label={t('item.neededBy')}>
                <Controller control={form.control} name="neededBy" render={({ field }) => <NeededByInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />} />
              </FormField>
              {showProduct && fill.picked?.pack && skuValue === fill.picked.sku && (
                <GridItem colSpan={2} mt="-2"><PackNote picked={fill.picked} sku={skuValue} /></GridItem>
              )}
              <GridItem colSpan={{ base: 2, sm: 1 }}>
                <Controller control={form.control} name="priority" render={({ field }) => (
                  <SelectField label={t('item.priority')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} options={offeredPriorities(team?.enabledPriorities, item && String(item.priority)).map((k) => ({ value: k, label: `${k} - ${label(k)}` }))} />
                )} />
              </GridItem>
              <GridItem colSpan={{ base: 2, sm: 1 }}>
                <Controller control={form.control} name="subgroupId" render={({ field }) => (
                  <SelectField label={t('item.subgroup')} helperText={inactiveChosen ? t('item.subgroupInactive') : undefined} placeholder={t('item.noSubgroup')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} options={subgroups.map((g) => ({ value: g.id, label: named(g.name, g.active) }))} />
                )} />
              </GridItem>
            </SimpleGrid>
            <FormField label={t('item.notes')}>
              <Textarea autoresize rows={2} {...form.register('notes')} />
            </FormField>
            <ErrorAlert error={mutation.error ?? resubmit.error} locked={locked} loadingLatest={loading} onLoadLatest={opened ? () => void loadLatest() : undefined} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        {item && resubmittable ? (
          <Menu.Root positioning={{ placement: 'top-end' }} open={saveMenuOpen && !busy} onOpenChange={(e) => setSaveMenuOpen(e.open)} lazyMount unmountOnExit>
            {needsEdit && <Text textStyle="xs" color="fg.muted" alignSelf="center" me="3">{t('item.resubmitNeedsEdit')}</Text>}
            <Group attached>
              <Button size="sm" type="submit" form="item-form" loading={busy} disabled={needsEdit || locked}>{t('item.saveAndResubmit')}</Button>
              <Menu.Trigger asChild>
                <IconButton size="sm" aria-label={t('item.saveOptions')} disabled={busy || needsEdit || locked}><LuChevronDown /></IconButton>
              </Menu.Trigger>
            </Group>
            <Portal>
              <Menu.Positioner>
                <Menu.Content>
                  <Menu.Item value="save" onSelect={() => { setSaveMenuOpen(false); void submitWith(false)(); }}>
                    <LuSave />{t('common:actions.save')}
                  </Menu.Item>
                </Menu.Content>
              </Menu.Positioner>
            </Portal>
          </Menu.Root>
        ) : (
          <Button size="sm" type="submit" form="item-form" loading={busy} disabled={locked}>{item ? t('common:actions.save') : t('item.add')}</Button>
        )}
      </DialogFooter>
    </>
  );
}

export function ItemFormModal(props: Props) {
  const { t } = useTranslation('batches');
  // Closing the dialog releases a conflict lock.
  const close = () => {
    if (props.item) unlockConflict(itemKey(props.item.id));
    props.onClose();
  };
  return (
    <AppDialog open={props.open} onClose={close} title={props.item ? t('item.editTitle') : t('item.addTitle')} size="lg">
      <Inner {...props} onClose={close} />
    </AppDialog>
  );
}
