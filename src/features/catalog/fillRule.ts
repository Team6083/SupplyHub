/*
 * The one rule of filling a form's product fields from the parts catalog and a store: a field the user has not touched is
 * filled; a field the user has touched is never changed, and a differing value is offered below it.
 */
import { safeHttpUrl } from '../../lib/safeHttpUrl';

export type Source = 'catalog' | 'store';

/** A listed vendor's id, 'other' for one named in free text, or '' for none. */
export interface FillVendor { id: string; name: string }
export interface FillPrice { amount: string; currency: string }

export type Fields = { name: string; vendor: FillVendor; sku: string; productUrl: string; price: FillPrice; gtin: string; unitsPerPack: string };
export type Field = keyof Fields;
type Value = Fields[Field];

/** What one source has, by field. */
export type Found = Partial<Fields>;
export type Sources = Partial<Record<Source, Found>>;
/** What was put in a field and by whom, until the user edits it; 'query' is what a lookup was asked with. */
export type Origins = Partial<Record<Field, { by: Source | 'query'; value: Value }>>;

/** A value to put in a field, or (without one) to clear. */
export type Write = { [F in Field]: { field: F; value?: Fields[F] } }[Field];
export type Offer = { [F in Field]: { field: F; source: Source; value: Fields[F] } }[Field];

/** Which source wins. */
const ORDER: readonly Source[] = ['store', 'catalog'];

export function hostOf(url: string | null | undefined) {
  const safe = safeHttpUrl(url);
  return safe && new URL(safe).hostname.replace(/^www\./, '');
}

export function offerText(value: Value): string {
  if (typeof value === 'string') return value;
  return 'amount' in value ? `${value.amount} ${value.currency}` : value.name || value.id;
}

function isEmpty(value: Value | undefined): boolean {
  if (value === undefined) return true;
  if (typeof value === 'string') return !value.trim();
  if ('amount' in value) return !value.amount.trim();
  return !value.id || (value.id === 'other' && !value.name.trim());
}

/** A value as far as differences in it mean something. */
function meaning(field: Field, value: string | FillPrice): string {
  if (typeof value !== 'string') return `${Number(value.amount)} ${value.currency}`;
  if (field === 'sku') return value.trim().toLowerCase();
  if (field === 'unitsPerPack') return String(Number(value));
  const url = field === 'productUrl' ? safeHttpUrl(value.trim()) : undefined;
  if (!url) return value.trim();
  const { host, pathname } = new URL(url);
  return `${host.replace(/^www\./, '')}${pathname.replace(/\/+$/, '')}`;
}

export function isSame(field: Field, a: Value | undefined, b: Value | undefined): boolean {
  if (a === undefined || b === undefined || isEmpty(a) || isEmpty(b)) return false;
  if (typeof a === 'object' && 'id' in a) {
    if (typeof b !== 'object' || !('id' in b)) return false;
    const name = a.name.trim().toLowerCase();
    return (a.id !== 'other' && a.id === b.id) || (!!name && name === b.name.trim().toLowerCase());
  }
  if (typeof b === 'object' && 'id' in b) return false;
  return meaning(field, a) === meaning(field, b);
}

/** Whether writing `b` over `a` would change nothing at all. */
function isWritten(a: Value | undefined, b: Value): boolean {
  if (a === undefined) return false;
  if (typeof a === 'string' || typeof b === 'string') return typeof a === 'string' && typeof b === 'string' && a.trim() === b;
  if ('amount' in a || 'amount' in b) return 'amount' in a && 'amount' in b && a.amount.trim() === b.amount && a.currency === b.currency;
  return a.id === b.id && (a.id !== 'other' || a.name.trim() === b.name);
}

/** The values that are there, texts trimmed. */
export function compact(values: Found): Found {
  return Object.fromEntries(Object.entries(values).flatMap(([field, value]) => (isEmpty(value) ? [] : [[field, typeof value === 'string' ? value.trim() : value]]))) as Found;
}

/**
 * Whether the store's vendor is only another name for the catalog's: without a matched vendor it is often just the
 * store's host, and unless the two addresses say otherwise the catalog's supplier is that store.
 */
function isSupplier({ catalog, store }: Sources): boolean {
  if (store?.vendor?.id !== 'other' || isEmpty(catalog?.vendor)) return false;
  const [supplier, found] = [hostOf(catalog?.productUrl), hostOf(store.productUrl)];
  return !supplier || !found || supplier === found;
}

function candidates(field: Field, sources: Sources): { source: Source; value: Value }[] {
  return ORDER.flatMap((source) => {
    const value = sources[source]?.[field];
    if (value === undefined || isEmpty(value) || (field === 'vendor' && source === 'store' && isSupplier(sources))) return [];
    return [{ source, value }];
  });
}

/**
 * What to write into the form, and where its values then come from. `current` has the form's fields. `touched` ones are
 * left alone unless empty, but `search` (its text was only what was looked up) is not one of them. `fresh` is a run about
 * another product: what a previous run filled and this one has nothing for is cleared.
 */
export function planFill({ current, sources, touched, origins, fresh = false, search }: {
  current: Partial<Fields>; sources: Sources; touched: ReadonlySet<Field>; origins: Origins; fresh?: boolean; search?: Field;
}): { writes: Write[]; origins: Origins } {
  const writes: Write[] = [];
  const next: Origins = { ...origins };
  for (const field of Object.keys(current) as Field[]) {
    const value = current[field];
    if (field !== search && touched.has(field) && !isEmpty(value)) continue;
    const found = candidates(field, sources);
    const [best] = found;
    if (best) {
      const by = next[field]?.by;
      // The store's address for the same page may lack the query that tells a size or colour.
      const samePage = field === 'productUrl' && best.source === 'store' && isSame(field, value, best.value);
      const write = !samePage && !isWritten(value, best.value);
      if (write) writes.push({ field, value: best.value } as Write);
      // A value that stays is the other source's once the one it came from no longer has it.
      if (write || (by && by !== 'query' && !found.some((c) => c.source === by && isSame(field, c.value, value)))) next[field] = { by: best.source, value: best.value };
    } else if (fresh && field !== search && next[field]) {
      writes.push({ field });
      delete next[field];
    }
  }
  return { writes, origins: next };
}

/** What to offer below a field: the first value, in the order of its sources, that differs from the current one. */
export function offerFor(field: Field, current: Value | undefined, sources: Sources): Offer | null {
  const other = candidates(field, sources).find((c) => !isSame(field, current, c.value));
  return other ? ({ field, ...other } as Offer) : null;
}

/** The fields whose current value came from the store. */
export function storeFilled(current: Partial<Fields>, origins: Origins): Field[] {
  return (Object.keys(current) as Field[]).filter((f) => origins[f]?.by === 'store' && isSame(f, current[f], origins[f]?.value));
}
