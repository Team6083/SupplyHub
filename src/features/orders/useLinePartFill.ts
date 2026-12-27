import { useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { SupplierPartListItem } from '../../api/partbook/generated/model';
import { useMeta } from '../../api/procurementHub/meta';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import { lookupSupplierPart } from '../batches/productLookup';
import type { FillState } from '../catalog/FillStatus';
import { packSize } from '../catalog/partDetails';
import type { Picked } from '../catalog/PickNotes';

interface LineValues {
  teamId: string;
  name: string;
  sku: string;
  quantity: string;
  price: string;
}

/**
 * Fills a new line from a supplier part of the parts catalog. Name and SKU come from the part, asking before they replace
 * something typed; the unit price comes from the product lookup when it is in the order's currency. The store's name for
 * the part is only offered.
 */
export function useLinePartFill(form: UseFormReturn<LineValues>, currency: string) {
  const api = useHubApi();
  const lookupEnabled = useMeta().data?.lookupEnabled === true;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [conflicts, setConflicts] = useState<{ name?: string; sku?: string }>({});
  const [status, setStatus] = useState<FillState | null>(null);
  // What a store calls the chosen part, whose catalog name is kept unless the user takes this one.
  const [storeName, setStoreName] = useState<string | null>(null);
  // What the last choice put in the form: the next one may replace that without asking.
  const filled = useRef<{ name?: string; sku?: string; price?: string }>({});
  const seq = useRef(0);

  const set = (field: 'name' | 'sku' | 'price', value: string) => {
    filled.current[field] = value;
    form.setValue(field, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  };
  const choose = async (s: SupplierPartListItem) => {
    const mine = ++seq.current;
    setStoreName(null);
    // A price that was looked up for the previous choice is not this product's.
    if (filled.current.price && form.getValues('price') === filled.current.price) set('price', '');
    const asked: { name?: string; sku?: string } = {};
    const next = { name: s.part?.name ?? '', sku: s.sku ?? '' };
    for (const field of ['name', 'sku'] as const) {
      const current = form.getValues(field).trim();
      if (current === next[field]) continue;
      if (!current || current === filled.current[field]) set(field, next[field]);
      else if (next[field]) asked[field] = next[field];
    }
    setConflicts(asked);
    setPicked({ sku: next.sku, pack: packSize(s, null), noSupplier: false });
    const done = { looking: false, catalog: (['name', 'sku'] as const).some((f) => next[f] && asked[f] === undefined), lookup: false };
    if (!lookupEnabled) {
      setStatus({ ...done, searched: false });
      return;
    }
    setStatus({ ...done, looking: true, searched: true });
    const r = await lookupSupplierPart(api, s);
    if (mine !== seq.current) return;
    const found = r?.unitPrice ?? undefined;
    const usable = found?.currency === currency;
    const fill = usable && !form.getValues('price').trim();
    if (fill && found) set('price', found.amount);
    setStoreName(r?.name.trim() || null);
    setStatus({ ...done, lookup: fill, searched: true, otherPrice: usable ? undefined : found });
  };
  const conflictFields = (['name', 'sku'] as const).filter((f) => conflicts[f] !== undefined);
  return {
    choose,
    picked,
    status,
    conflictFields,
    overwrite: () => {
      for (const f of conflictFields) set(f, conflicts[f]!);
      setStatus((cur) => cur && { ...cur, catalog: true });
      setConflicts({});
    },
    keep: () => setConflicts({}),
    // Not while the overwrite prompt is asking about the name.
    storeName: conflicts.name === undefined ? storeName : null,
    takeStoreName: () => {
      if (storeName) set('name', storeName);
    },
  };
}
