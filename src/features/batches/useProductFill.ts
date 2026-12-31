import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { SupplierPart } from '../../api/partbook/generated/model';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import type { Vendor } from '../../api/procurementHub/types';
import { safeHttpUrl } from '../../lib/safeHttpUrl';
import type { FillState } from '../catalog/FillStatus';
import { compact, isSame, type Field, type Fields, type Found, type Write } from '../catalog/fillRule';
import { catalogProduct, packSize, type PartPick } from '../catalog/partDetails';
import type { Picked } from '../catalog/PackNote';
import { useFieldFill } from '../catalog/useFieldFill';
import { findPartBySku, usePartPick } from '../catalog/usePartSearch';
import type { ItemForm } from './itemForm';
import { isSameProduct, LOOKUP_FIELD, lookupSupplierPart, type LookupResult } from './productLookup';

const INPUTS: Partial<Record<keyof ItemForm, Field>> = {
  name: 'name', vendorId: 'vendor', vendorName: 'vendor', sku: 'sku', productUrl: 'productUrl', unitPrice: 'price', currency: 'price',
};

interface Options {
  form: UseFormReturn<ItemForm>;
  currencies: string[];
  /** The currency of a price that is cleared when the vendor has none. */
  baseCurrency: string;
  vendors: Vendor[];
  lookupEnabled: boolean;
  /** The user may read the parts catalog. */
  catalog: boolean;
  /** An existing or copied item: its values are the user's. */
  prefilled: boolean;
}

/**
 * Fills the product fields of the item form from the product lookup and the parts catalog, by the rule of
 * `catalog/fillRule`, records what the lookup filled, and tells how it went.
 */
export function useProductFill({ form, currencies, baseCurrency, vendors, lookupEnabled, catalog, prefilled }: Options) {
  const api = useHubApi();
  const qc = useQueryClient();
  // The lookup or catalog choice at hand.
  const [run, setRun] = useState<Pick<FillState, 'looking' | 'searched'> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [inStock, setInStock] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [expanded, setExpanded] = useState(false);
  const lookupSeq = useRef(0);
  // The supplier part of the current catalog choice.
  const chosen = useRef<SupplierPart | null>(null);

  const vendorName = (id: string) => vendors.find((v) => v.id === id)?.name;
  const vendorCurrency = (id: string) => {
    const currency = vendors.find((v) => v.id === id)?.defaultCurrency;
    return currency && currencies.includes(currency) ? currency : undefined;
  };
  const set = (key: 'name' | 'vendorId' | 'vendorName' | 'sku' | 'productUrl' | 'unitPrice' | 'currency', value: string) =>
    form.setValue(key, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  const read = (): Partial<Fields> => {
    const v = form.getValues();
    return {
      name: v.name,
      vendor: { id: v.vendorId, name: v.vendorId === 'other' ? v.vendorName : vendorName(v.vendorId) ?? '' },
      sku: v.sku,
      productUrl: v.productUrl,
      price: { amount: v.unitPrice, currency: v.currency },
    };
  };
  const write = (change: Write) => {
    switch (change.field) {
      case 'vendor': {
        const id = change.value?.id ?? '';
        set('vendorId', id);
        set('vendorName', change.value?.id === 'other' ? change.value.name : '');
        // A vendor brings its currency, as choosing it does, unless there is a price already.
        const currency = vendorCurrency(id);
        if (currency && !form.getValues('unitPrice').trim()) set('currency', currency);
        break;
      }
      case 'price':
        set('unitPrice', change.value?.amount ?? '');
        set('currency', change.value?.currency ?? vendorCurrency(form.getValues('vendorId')) ?? baseCurrency);
        break;
      case 'gtin':
      case 'unitsPerPack':
        // An item has no barcode and no pack size.
        break;
      default:
        set(change.field, change.value ?? '');
    }
  };
  const fill = useFieldFill({ form, inputs: INPUTS, read, write, prefilled });

  const fromCatalog = (part: PartPick): Found => {
    const p = catalogProduct(part.name, part.offer, vendors);
    return compact({
      name: p.name,
      vendor: p.vendorId ? { id: p.vendorId, name: vendorName(p.vendorId) ?? '' } : { id: p.vendorName ? 'other' : '', name: p.vendorName },
      sku: p.sku,
      productUrl: p.url,
    });
  };
  const fromStore = (r: LookupResult): Found => compact({
    name: r.name,
    vendor: r.vendorId ? { id: r.vendorId, name: vendorName(r.vendorId) ?? r.vendorName } : { id: r.vendorName.trim() ? 'other' : '', name: r.vendorName.trim() },
    sku: r.sku,
    productUrl: r.url,
    price: r.unitPrice && currencies.includes(r.unitPrice.currency) ? r.unitPrice : undefined,
  });
  const notes = (part: PartPick): Picked => ({
    sku: part.offer?.supplierPart.sku?.trim() ?? '',
    pack: part.offer ? packSize(part.offer.supplierPart, part.unit) : null,
    noSupplier: !part.offer,
  });

  /** Drops what a lookup in flight or before still had to say. */
  const reset = () => {
    lookupSeq.current++;
    setRun(null);
    setError(null);
    setInStock(null);
    setPicked(null);
  };

  const fillFromPart = async (part: PartPick) => {
    chosen.current = part.offer?.supplierPart ?? null;
    const own = fromCatalog(part);
    fill.apply({ catalog: own }, { fresh: true });
    setPicked(notes(part));
    setExpanded(true);
    if (!lookupEnabled || !part.offer) {
      setRun({ looking: false, searched: false });
      return;
    }
    const seq = ++lookupSeq.current;
    setRun({ looking: true, searched: true });
    const r = await lookupSupplierPart(api, part.offer.supplierPart);
    if (seq !== lookupSeq.current) return;
    setRun({ looking: false, searched: true });
    if (!r) return;
    fill.apply({ catalog: own, store: fromStore(r) });
    setInStock(r.inStock);
  };
  const pick = usePartPick(reset, (part) => void fillFromPart(part));

  /** Whether the answer to a lookup is about the chosen supplier part. */
  const isChosen = (r: LookupResult) => {
    const part = chosen.current;
    if (!part) return false;
    const sku = part.sku?.trim();
    return sku ? isSameProduct(r, sku, part.url) : isSame('productUrl', part.url ?? '', r.url);
  };

  const runLookup = async (q: string) => {
    q = q.trim();
    if (!q) return;
    const isUrl = !!safeHttpUrl(q);
    const key = isUrl ? 'productUrl' : 'sku';
    if (!form.getValues(key).trim()) fill.seed(key, q);
    // Read when the answer is there: a pasted address reaches its field only after this has started. A saved value
    // that is looked up stays the user's.
    const search = () => (form.getValues(key).trim() === q && q !== (form.formState.defaultValues?.[key] ?? '').trim() ? key : undefined);
    pick.cancel();
    const seq = ++lookupSeq.current;
    setError(null);
    setInStock(null);
    setRun({ looking: true, searched: true });
    setExpanded(true);
    try {
      const r = await api.get<LookupResult>('/lookup', { query: { q } });
      if (seq !== lookupSeq.current) return;
      const same = isChosen(r);
      const store = fromStore(r);
      if (same) {
        const before = fill.sources();
        fill.apply({ catalog: before.catalog, store: { ...before.store, ...store } }, { search: search() });
      } else {
        chosen.current = null;
        setPicked(null);
        fill.apply({ store }, { fresh: true, search: search() });
      }
      setInStock(r.inStock);
      const sku = r.sku.trim();
      if (same || !catalog || !isUrl || !sku) return;
      const part = await findPartBySku(qc, sku);
      // Another store may use the same SKU for something else.
      if (!part?.offer || seq !== lookupSeq.current || !isSameProduct(r, sku, part.offer.supplierPart.url)) return;
      chosen.current = part.offer.supplierPart;
      fill.apply({ catalog: fromCatalog(part), store }, { search: search() });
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

  return {
    busy: run?.looking === true, status: run && { ...run, catalog: fill.has('catalog'), lookup: fill.has('store'), inStock }, error, picked, pick, expanded, runLookup,
    /** The fields that the external lookup filled: the server records them as its provenance. */
    lookupFields: fill.storeFields.flatMap((f) => (f === 'gtin' || f === 'unitsPerPack' ? [] : [LOOKUP_FIELD[f]])),
    offer: fill.offer,
    take: fill.take,
    /** Forgets every run, for a form that is filled anew. */
    restart: () => {
      pick.cancel();
      reset();
      chosen.current = null;
      fill.reset();
    },
    expand: () => setExpanded(true),
    fillManually: () => {
      pick.cancel();
      setExpanded(true);
    },
  };
}
