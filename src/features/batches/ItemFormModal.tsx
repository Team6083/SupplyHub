import { Alert, Button, Dialog, Group, IconButton, Input, GridItem, Menu, NativeSelect, Portal, Separator, SimpleGrid, Stack, Text, Textarea } from '@chakra-ui/react';
import { toaster } from '@team6083/ui';
import { ComponentProps, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LuChevronDown, LuSave } from 'react-icons/lu';
import { useAddItem, useItemAction, usePutItem, useReloadItems } from '../../api/procurementHub/batches';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import { errorMessage } from '../../api/errors';
import { useVendors } from '../../api/procurementHub/vendors';
import { useMeta } from '../../api/procurementHub/meta';
import { itemKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import type { BatchItem as Item } from '../../api/procurementHub/batches';
import type { Batch, Team } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { closestPriority, offeredPriorities, priorityLabel } from '../teams/priority';
import { isEditedSinceReturn } from './rules';
import { NeededByInput } from './NeededByInput';
import { emptyItemForm, makeItemFormSchema, itemToForm, safeHttpUrl, toItemRequest, type ItemForm } from './itemForm';
import { FORM_TO_LOOKUP_FIELD, LOOKUP_PROVIDER, planLookupFill, type LookupField, type LookupPatch, type LookupResult } from './productLookup';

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
  // Product lookup: fills empty fields, asks before overwriting, marks what it filled until edited.
  const api = useHubApi();
  const lookupEnabled = meta.data?.lookupEnabled === true;
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<unknown>(null);
  const [lookupNote, setLookupNote] = useState('');
  const [lookupNoteColor, setLookupNoteColor] = useState<ComponentProps<typeof Text>['color']>('fg.muted');
  const [pending, setPending] = useState<LookupPatch[]>([]);
  const [autoFilled, setAutoFilled] = useState<LookupField[]>([]);
  const applyPatches = (patches: LookupPatch[]) => {
    for (const p of patches) {
      for (const [k, v] of Object.entries(p.values)) form.setValue(k as keyof ItemForm, v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
    }
    setAutoFilled((cur) => [...new Set([...cur, ...patches.map((p) => p.field)])]);
  };
  useEffect(() => {
    // Only the user's own edits (type "change") end the mark; setValue calls from the lookup do not.
    return form.subscribe({
      formState: { values: true },
      callback: ({ name, type }) => {
        const f = name && type === 'change' ? FORM_TO_LOOKUP_FIELD[name as keyof ItemForm] : undefined;
        if (f) setAutoFilled((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : cur));
      },
    });
  }, [form]);
  // Lookup first: a new item starts with just a query box; product fields stay in form state while hidden.
  const lookupFirst = lookupEnabled && !item && !prefill;
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const showProduct = !lookupFirst || expanded;
  const lookupSeq = useRef(0);
  const runLookup = async (q: string) => {
    q = q.trim();
    if (!q) return;
    // Seed the URL or SKU field from the query when empty (a result fills them anyway when it has them).
    if (safeHttpUrl(q)) {
      if (!form.getValues('productUrl').trim()) form.setValue('productUrl', q, { shouldDirty: true });
    } else if (!form.getValues('sku').trim()) form.setValue('sku', q, { shouldDirty: true });
    const seq = ++lookupSeq.current;
    setLookupBusy(true);
    setLookupError(null);
    setLookupNote('');
    setLookupNoteColor('fg.muted');
    setPending([]);
    try {
      const r = await api.get<LookupResult>('/lookup', { query: { q } });
      if (seq !== lookupSeq.current) return;
      const { fills, conflicts } = planLookupFill(form.getValues(), r, currencies);
      applyPatches(fills);
      setPending(conflicts);
      setExpanded(true);

      if (r.inStock === true) {
        setLookupNote(t('lookup.inStock'));
        setLookupNoteColor('fg.success');
      } else if (r.inStock === false) {
        setLookupNote(t('lookup.outOfStock'));
        setLookupNoteColor('fg.warning');
      }
    } catch (e) {
      if (seq === lookupSeq.current) {
        setLookupError(e);
        setExpanded(true);
      }
    } finally {
      if (seq === lookupSeq.current) setLookupBusy(false);
    }
  };
  const onUrlPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text').trim();
    if (lookupEnabled && safeHttpUrl(text)) void runLookup(text);
  };
  const mark = (f: LookupField) => (autoFilled.includes(f) ? t('lookup.autoFilled') : undefined);
  const submitWith = (andResubmit: boolean) => form.handleSubmit((v) => {
    const body = { ...toItemRequest(v), ...(!item && relatedTo ? { relatedItemId: relatedTo.id } : {}), ...(!item && autoFilled.length > 0 ? { autoFilledFields: autoFilled, lookupProvider: LOOKUP_PROVIDER } : {}) };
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
  }, () => setExpanded(true));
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
            {lookupFirst && !expanded && (
              <Stack gap="1">
                <FormField label={t('lookup.queryLabel')} helperText={t('lookup.queryHelp')}>
                  <Group attached w="full">
                    <Input flex="1" value={query} placeholder={t('lookup.queryPlaceholder')} onChange={(e) => setQuery(e.currentTarget.value)}
                      onPaste={onUrlPaste} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void runLookup(query); } }} />
                    <Button type="button" size="sm" h="auto" alignSelf="stretch" variant="outline" loading={lookupBusy} onClick={() => void runLookup(query)}>{t('lookup.action')}</Button>
                  </Group>
                </FormField>
                <Button type="button" size="sm" variant="ghost" alignSelf="start" ms="-2" onClick={() => setExpanded(true)}>{t('lookup.manual')}</Button>
                <Separator mt="2" />
              </Stack>
            )}
            {showProduct && (
              <>
                <FormField label={t('item.name')} required helperText={mark('name')} errorText={fieldError(err.name)}>
                  <Input {...form.register('name')} />
                </FormField>
                <FormField label={t('item.productUrl')} helperText={mark('productUrl') ?? (lookupEnabled ? t('lookup.help') : undefined)} errorText={fieldError(err.productUrl)}>
                  {lookupEnabled ? (
                    <Group attached w="full">
                      <Input flex="1" type="url" placeholder="https://" onPaste={onUrlPaste} {...form.register('productUrl')} />
                      <Button type="button" size="sm" h="auto" alignSelf="stretch" variant="outline" loading={lookupBusy}
                        onClick={() => void runLookup(form.getValues('productUrl') || form.getValues('sku'))}>
                        {t('lookup.action')}
                      </Button>
                    </Group>
                  ) : (
                    <Input type="url" placeholder="https://" {...form.register('productUrl')} />
                  )}
                </FormField>
                {/* Vendor, SKU and price share a row (the price keeps a little more room for its currency). */}
                <SimpleGrid templateColumns={{ base: '1fr', sm: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.3fr)' }} gap="3">
                  <Controller control={form.control} name="vendorId" render={({ field }) => (
                    <SelectField label={t('item.vendor')} helperText={mark('vendorId')} placeholder={t('item.noVendor')} name={field.name} value={field.value} onBlur={field.onBlur}
                      // Choosing a listed vendor fills in its default currency (still changeable afterwards).
                      onChange={(id) => {
                        field.onChange(id);
                        const currency = vendors.data?.find((v) => v.id === id)?.defaultCurrency;
                        if (currency && currencies.includes(currency)) form.setValue('currency', currency, { shouldDirty: true });
                      }}
                      options={[...offeredVendors.map((v) => ({ value: v.id, label: named(v.name, v.active) })), { value: 'other', label: t('item.vendorOther') }]} />
                  )} />
                  <FormField label={t('item.sku')} helperText={mark('sku')}>
                    <Input {...form.register('sku')} />
                  </FormField>
                  {/* Price and currency read as one input: the currency is the price's end addon. */}
                  <FormField label={t('item.unitPrice')} required helperText={mark('estimatedUnitPrice')} errorText={fieldError(err.unitPrice) ?? fieldError(err.currency)}>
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
                  {vendorChoice === 'other' && (
                    <GridItem colSpan={{ base: 1, sm: 3 }}>
                      <FormField label={t('item.vendorOtherName')}>
                        <Input {...form.register('vendorName')} />
                      </FormField>
                    </GridItem>
                  )}
                </SimpleGrid>
              </>
            )}
            {lookupEnabled && lookupError != null && (
              <Alert.Root status="warning" role="status">
                <Alert.Indicator />
                <Alert.Content><Alert.Description>{errorMessage(t, lookupError)}</Alert.Description></Alert.Content>
              </Alert.Root>
            )}
            {lookupEnabled && pending.length > 0 && (
              <Alert.Root status="info" role="status">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Description>
                    {t('lookup.overwritePrompt', { fields: pending.map((p) => t(`lookup.fields.${p.field}`)).join(', ') })}
                  </Alert.Description>
                  <Group mt="2">
                    <Button size="sm" type="button" onClick={() => { applyPatches(pending); setPending([]); }}>{t('lookup.overwrite')}</Button>
                    <Button size="sm" type="button" variant="outline" onClick={() => setPending([])}>{t('lookup.keep')}</Button>
                  </Group>
                </Alert.Content>
              </Alert.Root>
            )}
            {lookupEnabled && lookupNote && <Text fontSize="sm" color={lookupNoteColor}>{lookupNote}</Text>}
            <SimpleGrid templateColumns={{ base: '1fr', sm: '7rem 1fr 1fr' }} gap="3">
              <FormField label={t('item.quantity')} required errorText={fieldError(err.quantity)}>
                <Input inputMode="numeric" {...form.register('quantity')} />
              </FormField>
              <Controller control={form.control} name="priority" render={({ field }) => (
                <SelectField label={t('item.priority')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} options={offeredPriorities(team?.enabledPriorities, item && String(item.priority)).map((k) => ({ value: k, label: `${k} - ${label(k)}` }))} />
              )} />
              <Controller control={form.control} name="subgroupId" render={({ field }) => (
                <SelectField label={t('item.subgroup')} helperText={inactiveChosen ? t('item.subgroupInactive') : undefined} placeholder={t('item.noSubgroup')} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} options={subgroups.map((g) => ({ value: g.id, label: named(g.name, g.active) }))} />
              )} />
            </SimpleGrid>
            <FormField label={t('item.neededBy')} w={{ base: 'full', sm: '16rem' }}>
              <Controller control={form.control} name="neededBy" render={({ field }) => <NeededByInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />} />
            </FormField>
            <FormField label={t('item.purpose')} required={!purposeOptional} errorText={fieldError(err.purpose)}>
              <Textarea autoresize rows={2} {...form.register('purpose')} />
            </FormField>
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
