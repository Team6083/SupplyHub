import {
  createVendor,
  getListReferenceRatesQueryOptions,
  getListVendorsQueryOptions,
  deleteReferenceRate,
  putReferenceRate,
  replaceVendor,
  syncVendorsFromPartbook,
  useListPartbookNameConflicts,
  useListReferenceRates,
  useListVendors,
} from './generated/endpoints';
import type { VendorRequest } from './generated/model';
import type { ReferenceRate, Vendor } from './types';
import { useHubMutation } from './useHubMutation';
import { writeVersioned } from '../versioned';
import { useQueryClient } from '@tanstack/react-query';
import { rateKey, vendorKey } from './recordKeys';

export type VendorBody = VendorRequest;

/** `select` for list queries: a stable function, so the query does not re-run it on every render. */
const items = <T,>(page: { items: T[] }) => page.items;

/** GET /vendors; the list is open to every signed-in user. */
export function useVendors(includeInactive = false) {
  return useListVendors({ includeInactive: includeInactive || undefined }, { query: { select: items } });
}

/**
 * For Load latest: the vendor as it is now (`vendor` undefined when it is gone; there is no GET of one vendor), or
 * undefined when the list cannot be read.
 */
export function useReloadVendor(id: string) {
  const qc = useQueryClient();
  return () =>
    qc
      .fetchQuery({ ...getListVendorsQueryOptions({ includeInactive: true }), staleTime: 0 })
      .then((page) => ({ vendor: page.items.find((v) => v.id === id) as Vendor | undefined }))
      .catch(() => undefined);
}

export function useCreateVendor() {
  return useHubMutation<VendorBody, Vendor>({
    mutationFn: (body) => createVendor(body),
  });
}

/** POST /vendors/sync-partbook: schedules the partbook vendor sync to run now (202, no body). */
export function useSyncPartbook() {
  return useHubMutation<void, void>({
    mutationFn: () => syncVendorsFromPartbook(),
  });
}

/** GET /partbook/name-conflicts: unlinked supplier companies a local vendor shares a name with (not paged). Only for users who may edit vendors. */
export function usePartbookNameConflicts(enabled: boolean) {
  return useListPartbookNameConflicts({ query: { enabled, select: items } });
}

export function usePutVendor() {
  return useHubMutation<{ vendor: Vendor; body: VendorBody }, Vendor>({
    mutationFn: ({ vendor, body }) => writeVersioned(vendorKey(vendor.id), vendor.version, (headers) => replaceVendor(vendor.id, body, headers)),
  });
}

/** GET /reference-rates: the global rates to the base currency, readable by everyone. */
export function useReferenceRates() {
  return useListReferenceRates({ query: { select: items } });
}

/** For Load latest: the rate as it is now (`rate` undefined when none is set), or undefined when the list cannot be read. */
export function useReloadRate() {
  const qc = useQueryClient();
  return (currency: string) =>
    qc
      .fetchQuery({ ...getListReferenceRatesQueryOptions(), staleTime: 0 })
      .then((page) => ({ rate: page.items.find((r) => r.currency === currency) as ReferenceRate | undefined }))
      .catch(() => undefined);
}

/** PUT /reference-rates/{currency}: creates with `If-None-Match: *`, replaces with `If-Match` (the rate's version). */
export function usePutRate() {
  return useHubMutation<{ currency: string; rateToBase: string; existing?: ReferenceRate }, ReferenceRate>({
    // Creating goes through writeVersioned too: a 412 (someone else set the rate) then locks until Load latest.
    mutationFn: ({ currency, rateToBase, existing }) =>
      writeVersioned(rateKey(currency), existing?.version ?? 0, (headers) =>
        putReferenceRate(currency, { rateToBase }, existing ? headers : { 'If-None-Match': '*' }),
      ),
  });
}

export function useDeleteRate() {
  return useHubMutation<ReferenceRate, void>({
    mutationFn: (rate) => writeVersioned(rateKey(rate.currency), rate.version, (headers) => deleteReferenceRate(rate.currency, headers)),
  });
}
