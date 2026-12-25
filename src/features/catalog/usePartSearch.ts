import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  getGetCompanyQueryOptions,
  getListPartSupplierPartsQueryOptions,
  getListSupplierPartsQueryKey,
  getListSupplierPartsQueryOptions,
  listSupplierParts,
  useListParts,
} from '../../api/partbook/generated/endpoints';
import type { PartListItem, SupplierPart, SupplierPartListItem } from '../../api/partbook/generated/model';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { safeHttpUrl } from '../../lib/safeHttpUrl';
import { barcodeSearchText } from '../parts/barcode';
import { exactOffers, isGtin, type CatalogOffer, type PartPick } from './partDetails';

/** How many suggestions are listed; more typing narrows them down. */
const LIMIT = 8;

/** The text to search for in what was typed; '' when there is nothing to search (too short or long, or an address). */
function searchTerm(query: string): string {
  const text = barcodeSearchText(query.trim());
  return text.length >= 2 && text.length <= 200 && !safeHttpUrl(text) ? text : '';
}

/** Parts that can be bought, matching what is being typed, once typing pauses. */
export function usePartSuggestions(query: string) {
  const term = searchTerm(query);
  const debounced = useDebouncedValue(term, 250);
  const ready = !!term && debounced === term;
  const q = useListParts({ q: term, isPurchaseable: true, isTemplate: false, include: 'manufacturerParts', limit: LIMIT }, { query: { enabled: ready } });
  const parts = ready ? q.data?.items ?? [] : [];
  return { term, parts, loading: !!term && (!ready || q.isPending), error: ready && q.isError, none: ready && q.data?.items.length === 0 };
}

/**
 * The supplier parts of one company that match what is being typed. The API cannot search them by name, so all of them
 * are read once and filtered here.
 */
export function useCompanyPartSuggestions(companyId: string, query: string) {
  const term = searchTerm(query);
  const q = useQuery({
    queryKey: [...getListSupplierPartsQueryKey({ companyId, include: 'part' }), 'all'],
    queryFn: async ({ signal }) => {
      const items: SupplierPartListItem[] = [];
      let cursor: string | undefined;
      do {
        const page = await listSupplierParts({ companyId, include: 'part', limit: 200, cursor }, { signal });
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
    enabled: !!term,
    staleTime: 60_000,
  });
  const text = term.toLowerCase();
  const matches = term
    ? (q.data ?? [])
        .filter((s) => s.part?.status === 'active' && (s.part.name.toLowerCase().includes(text) || !!s.sku?.toLowerCase().includes(text) || isGtin(term, s.gtin)))
        .slice(0, LIMIT)
    : [];
  return { matches, loading: !!term && q.isPending, error: !!term && q.isError, none: !!term && !!q.data && matches.length === 0 };
}

async function toOffer(qc: QueryClient, supplierPart: SupplierPart): Promise<CatalogOffer> {
  // Without the company's name the rest is still of use.
  const companyName = await qc.fetchQuery({ ...getGetCompanyQueryOptions(supplierPart.companyId), staleTime: 60_000 }).then((c) => c.name, () => '');
  return { supplierPart, companyName };
}

/** The catalog's product for a SKU that exactly one supplier part has; null otherwise, also when the catalog fails. */
export async function findPartBySku(qc: QueryClient, sku: string): Promise<PartPick | null> {
  try {
    const { items } = await qc.fetchQuery({ ...getListSupplierPartsQueryOptions({ sku, include: 'part', limit: 2 }), staleTime: 0 });
    const found = items.length === 1 ? items[0] : undefined;
    if (found?.part?.status !== 'active') return null;
    return { name: found.part.name, unit: null, offer: await toOffer(qc, found) };
  } catch {
    return null;
  }
}

export type PartChoice =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'choose'; name: string; unit: string | null; offers: CatalogOffer[] };

/**
 * Choosing a suggested part: its supplier parts are read, and the user picks one when there are several. `onStart` runs
 * as soon as something is chosen; an answer that comes after another choice (or `cancel`) is dropped.
 */
export function usePartPick(onStart: () => void, onPicked: (pick: PartPick) => void) {
  const qc = useQueryClient();
  const seq = useRef(0);
  const [choice, setChoice] = useState<PartChoice>({ status: 'idle' });
  const cancel = () => {
    seq.current++;
    setChoice({ status: 'idle' });
  };
  const take = (pick: PartPick) => {
    cancel();
    onStart();
    onPicked(pick);
  };
  const choose = async (part: Pick<PartListItem, 'id' | 'name' | 'unit'>, term: string) => {
    const mine = ++seq.current;
    onStart();
    setChoice({ status: 'loading' });
    try {
      const { items } = await qc.fetchQuery({ ...getListPartSupplierPartsQueryOptions(part.id), staleTime: 0 });
      const offers = await Promise.all(items.map((s) => toOffer(qc, s)));
      if (mine !== seq.current) return;
      const exact = exactOffers(offers, term);
      const only = offers.length === 1 ? offers[0] : exact.length === 1 ? exact[0] : undefined;
      if (only || offers.length === 0) take({ name: part.name, unit: part.unit, offer: only });
      else setChoice({ status: 'choose', name: part.name, unit: part.unit, offers });
    } catch {
      if (mine === seq.current) setChoice({ status: 'error' });
    }
  };
  return { choice, choose, take, cancel };
}
