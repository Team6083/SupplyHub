import { useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { SupplierPartListItem } from '../../api/partbook/generated/model';
import { useMeta } from '../../api/procurementHub/meta';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import { lookupSupplierPart } from '../batches/productLookup';
import type { FillState } from '../catalog/FillStatus';
import { compact, type Field, type Fields, type Write } from '../catalog/fillRule';
import { packSize } from '../catalog/partDetails';
import type { Picked } from '../catalog/PickNotes';
import { useFieldFill } from '../catalog/useFieldFill';

interface LineValues {
  teamId: string;
  name: string;
  sku: string;
  quantity: string;
  price: string;
}

const INPUTS: Partial<Record<keyof LineValues, Field>> = { name: 'name', sku: 'sku', price: 'price' };

/**
 * Fills a new line from a supplier part of the parts catalog, by the rule of `catalog/fillRule`: name and SKU from the
 * part, the store's name for it and the unit price from the product lookup, the price only in the order's currency.
 */
export function useLinePartFill(form: UseFormReturn<LineValues>, currency: string) {
  const api = useHubApi();
  const lookupEnabled = useMeta().data?.lookupEnabled === true;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [run, setRun] = useState<Pick<FillState, 'looking' | 'searched' | 'otherPrice'> | null>(null);
  const seq = useRef(0);

  const set = (key: 'name' | 'sku' | 'price', value: string) => form.setValue(key, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  const read = (): Partial<Fields> => {
    const v = form.getValues();
    return { name: v.name, sku: v.sku, price: { amount: v.price, currency } };
  };
  const write = (change: Write) => {
    if (change.field === 'price') set('price', change.value?.amount ?? '');
    else if (change.field === 'name' || change.field === 'sku') set(change.field, change.value ?? '');
  };
  const fill = useFieldFill({ form, inputs: INPUTS, read, write });

  const choose = async (s: SupplierPartListItem) => {
    const mine = ++seq.current;
    const own = compact({ name: s.part?.name ?? '', sku: s.sku ?? '' });
    fill.apply({ catalog: own }, { fresh: true });
    setPicked({ sku: own.sku ?? '', pack: packSize(s, null), noSupplier: false });
    if (!lookupEnabled) {
      setRun({ looking: false, searched: false });
      return;
    }
    setRun({ looking: true, searched: true });
    const r = await lookupSupplierPart(api, s);
    if (mine !== seq.current) return;
    const found = r?.unitPrice ?? undefined;
    const usable = found?.currency === currency;
    if (r) fill.apply({ catalog: own, store: compact({ name: r.name, sku: r.sku, price: usable ? found : undefined }) });
    setRun({ looking: false, searched: true, otherPrice: usable ? undefined : found });
  };
  return {
    choose,
    picked,
    status: run && { ...run, catalog: fill.has('catalog'), lookup: fill.has('store') },
    offer: fill.offer,
    take: fill.take,
  };
}
