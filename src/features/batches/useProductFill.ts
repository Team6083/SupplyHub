import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import type { Vendor } from '../../api/procurementHub/types';
import { safeHttpUrl } from '../../lib/safeHttpUrl';
import type { FillState } from '../catalog/FillStatus';
import { catalogProduct, packSize, type PartPick } from '../catalog/partDetails';
import type { Picked } from '../catalog/PickNotes';
import { findPartBySku, usePartPick } from '../catalog/usePartSearch';
import type { ItemForm } from './itemForm';
import { FORM_TO_LOOKUP_FIELD, lookupSupplierPart, planLookupFill, type LookupField, type LookupPatch, type LookupResult } from './productLookup';

type Source = 'lookup' | 'catalog';

interface Options {
  form: UseFormReturn<ItemForm>;
  currencies: string[];
  vendors: Vendor[];
  lookupEnabled: boolean;
  /** The user may read the parts catalog. */
  catalog: boolean;
}

/**
 * Fills the product fields of the item form from the product lookup and the parts catalog: fills empty fields, asks
 * before overwriting, records what the lookup filled until it is edited, and tells how it went.
 */
export function useProductFill({ form, currencies, vendors, lookupEnabled, catalog }: Options) {
  const api = useHubApi();
  const qc = useQueryClient();
  // The lookup or catalog choice at hand, and where the values it filled came from.
  const [run, setRun] = useState<Pick<FillState, 'looking' | 'searched'> | null>(null);
  const [sources, setSources] = useState({ catalog: false, lookup: false });
  const [error, setError] = useState<unknown>(null);
  const [inStock, setInStock] = useState<boolean | null>(null);
  const [pending, setPending] = useState<{ patches: LookupPatch[]; source: Source } | null>(null);
  const [filled, setFilled] = useState<Partial<Record<LookupField, Source>>>({});
  const [picked, setPicked] = useState<Picked | null>(null);
  // What a store calls the part chosen from the catalog, whose name is kept unless the user takes this one.
  const [storeName, setStoreName] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const lookupSeq = useRef(0);

  const apply = (patches: LookupPatch[], source: Source) => {
    for (const p of patches) {
      for (const [k, v] of Object.entries(p.values)) form.setValue(k as keyof ItemForm, v, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
    }
    setFilled((cur) => ({ ...cur, ...Object.fromEntries(patches.map((p) => [p.field, source])) }));
    if (patches.length > 0) setSources((cur) => ({ ...cur, [source]: true }));
    // A vendor from the catalog brings its currency, as choosing it does, unless there is a price already.
    const vendorId = source === 'catalog' ? patches.find((p) => p.field === 'vendorId')?.values.vendorId : undefined;
    const currency = vendors.find((v) => v.id === vendorId)?.defaultCurrency;
    if (currency && currencies.includes(currency) && !form.getValues('unitPrice').trim()) form.setValue('currency', currency, { shouldDirty: true });
  };
  useEffect(() => {
    // Only the user's own edits (type "change") end the mark; setValue calls from here do not.
    return form.subscribe({
      formState: { values: true },
      callback: ({ name, type }) => {
        const f = name && type === 'change' ? FORM_TO_LOOKUP_FIELD[name as keyof ItemForm] : undefined;
        if (!f) return;
        setFilled((cur) => {
          if (!(f in cur)) return cur;
          const next = { ...cur };
          delete next[f];
          return next;
        });
      },
    });
  }, [form]);

  /** Drops what a lookup in flight or before still had to say. */
  const reset = () => {
    lookupSeq.current++;
    setRun(null);
    setSources({ catalog: false, lookup: false });
    setError(null);
    setInStock(null);
    setPending(null);
    setPicked(null);
    setStoreName(null);
  };

  const planCatalog = (part: PartPick) => planLookupFill(form.getValues(), { ...catalogProduct(part.name, part.offer, vendors), unitPrice: null, inStock: null }, currencies);
  const notes = (part: PartPick): Picked => ({
    sku: part.offer?.supplierPart.sku ?? '',
    pack: part.offer ? packSize(part.offer.supplierPart, part.unit) : null,
    noSupplier: !part.offer,
  });

  const fillFromPart = async (part: PartPick) => {
    const { fills, conflicts } = planCatalog(part);
    apply(fills, 'catalog');
    setPending(conflicts.length > 0 ? { patches: conflicts, source: 'catalog' } : null);
    setPicked(notes(part));
    setExpanded(true);
    if (!lookupEnabled || !part.offer) {
      setRun({ looking: false, searched: false });
      return;
    }
    // The catalog has no prices: the lookup fills what is still empty, and never asks to replace anything. The name is
    // only offered.
    const seq = ++lookupSeq.current;
    setRun({ looking: true, searched: true });
    const r = await lookupSupplierPart(api, part.offer.supplierPart);
    if (seq !== lookupSeq.current) return;
    setRun({ looking: false, searched: true });
    if (!r) return;
    apply(planLookupFill(form.getValues(), r, currencies).fills.filter((p) => p.field !== 'name'), 'lookup');
    setStoreName(r.name.trim() || null);
    setInStock(r.inStock);
  };
  const pick = usePartPick(reset, (part) => void fillFromPart(part));

  const runLookup = async (q: string) => {
    q = q.trim();
    if (!q) return;
    const isUrl = !!safeHttpUrl(q);
    // Seed the URL or SKU field from the query when empty (a result fills them anyway when it has them).
    if (isUrl) {
      if (!form.getValues('productUrl').trim()) form.setValue('productUrl', q, { shouldDirty: true });
    } else if (!form.getValues('sku').trim()) form.setValue('sku', q, { shouldDirty: true });
    pick.cancel();
    reset();
    const seq = lookupSeq.current;
    setRun({ looking: true, searched: true });
    setExpanded(true);
    try {
      const r = await api.get<LookupResult>('/lookup', { query: { q } });
      if (seq !== lookupSeq.current) return;
      const { fills, conflicts } = planLookupFill(form.getValues(), r, currencies);
      apply(fills, 'lookup');
      setPending(conflicts.length > 0 ? { patches: conflicts, source: 'lookup' } : null);
      setInStock(r.inStock);
      if (!catalog || !isUrl || !r.sku.trim()) return;
      const part = await findPartBySku(qc, r.sku.trim());
      if (!part || seq !== lookupSeq.current) return;
      apply(planCatalog(part).fills, 'catalog');
      setPicked(notes(part));
    } catch (e) {
      if (seq === lookupSeq.current) {
        setError(e);
        // The error says it: no status line beside it.
        setRun(null);
      }
    } finally {
      if (seq === lookupSeq.current) setRun((cur) => cur && { ...cur, looking: false });
    }
  };

  /** The fields that the external lookup filled: the server records them as its provenance. */
  const lookupFields = (Object.keys(filled) as LookupField[]).filter((f) => filled[f] === 'lookup');

  return {
    busy: run?.looking === true, status: run && { ...run, ...sources }, error, inStock, picked, pick, expanded, runLookup, lookupFields,
    pendingFields: pending?.patches.map((p) => p.field) ?? [],
    // Not while the overwrite prompt is asking about the name.
    storeName: pending?.patches.some((p) => p.field === 'name') ? null : storeName,
    takeStoreName: () => {
      if (storeName) apply([{ field: 'name', values: { name: storeName } }], 'lookup');
    },
    overwrite: () => {
      if (pending) apply(pending.patches, pending.source);
      setPending(null);
    },
    keep: () => setPending(null),
    expand: () => setExpanded(true),
    fillManually: () => {
      pick.cancel();
      setExpanded(true);
    },
  };
}
