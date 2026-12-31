import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { getGetPartQueryOptions } from '../../api/partbook/generated/endpoints';
import type { SupplierPartListItem } from '../../api/partbook/generated/model';
import { useMeta } from '../../api/procurementHub/meta';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import { lookupSupplierPart } from '../batches/productLookup';
import type { FillState } from '../catalog/FillStatus';
import { compact, type Field, type Fields, type Write } from '../catalog/fillRule';
import { packSize, unitsPerPack } from '../catalog/partDetails';
import type { Picked } from '../catalog/PackNote';
import { useFieldFill } from '../catalog/useFieldFill';

interface LineValues {
  teamId: string;
  name: string;
  sku: string;
  quantity: string;
  unitsPerPack: string;
  price: string;
}

const INPUTS: Partial<Record<keyof LineValues, Field>> = { name: 'name', sku: 'sku', unitsPerPack: 'unitsPerPack', price: 'price' };

/**
 * Fills a new line from a supplier part of the parts catalog, by the rule of `catalog/fillRule`: name and SKU from the
 * part, its pack size as the units per pack (see `unitsPerPack`), then what the product lookup finds, the price only in
 * the order's currency.
 */
export function useLinePartFill(form: UseFormReturn<LineValues>, currency: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  const lookupEnabled = useMeta().data?.lookupEnabled === true;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [run, setRun] = useState<Pick<FillState, 'looking' | 'searched' | 'otherPrice'> | null>(null);
  const seq = useRef(0);

  const set = (key: 'name' | 'sku' | 'unitsPerPack' | 'price', value: string) => form.setValue(key, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  const read = (): Partial<Fields> => {
    const v = form.getValues();
    return { name: v.name, sku: v.sku, unitsPerPack: v.unitsPerPack, price: { amount: v.price, currency } };
  };
  const write = (change: Write) => {
    if (change.field === 'price') set('price', change.value?.amount ?? '');
    else if (change.field === 'name' || change.field === 'sku') set(change.field, change.value ?? '');
    // A line without a known pack size counts single units.
    else if (change.field === 'unitsPerPack') set('unitsPerPack', change.value ?? '1');
  };
  const fill = useFieldFill({ form, inputs: INPUTS, read, write });

  const choose = async (s: SupplierPartListItem) => {
    const mine = ++seq.current;
    let own = compact({ name: s.part?.name ?? '', sku: s.sku ?? '', unitsPerPack: unitsPerPack(s, null) ?? '' });
    fill.apply({ catalog: own }, { fresh: true });
    setPicked({ sku: own.sku ?? '', pack: packSize(s, null), noSupplier: false });
    // Not the status of an earlier choice while the unit is asked for.
    setRun(lookupEnabled ? { looking: true, searched: true } : null);
    // A pack measured in a unit of its own fills only when that is the part's unit, which the search does not tell.
    if (s.packUnit !== null && unitsPerPack(s, s.packUnit)) {
      const unit = await qc.fetchQuery({ ...getGetPartQueryOptions(s.partId), staleTime: 60_000 }).then((p) => p.unit, () => null);
      if (mine !== seq.current) return;
      const size = unitsPerPack(s, unit);
      if (size) {
        own = { ...own, unitsPerPack: size };
        fill.apply({ catalog: own });
      }
    }
    if (!lookupEnabled) {
      setRun({ looking: false, searched: false });
      return;
    }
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
