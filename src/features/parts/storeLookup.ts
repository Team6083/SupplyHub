/* What the parts catalog knows about a product found at a store, for the New part dialog. */
import type { QueryClient } from '@tanstack/react-query';
import {
  getGetCompanyQueryKey,
  getGetCompanyQueryOptions,
  getListCompaniesQueryOptions,
  getListSupplierPartsQueryOptions,
} from '../../api/partbook/generated/endpoints';
import type { Company } from '../../api/partbook/generated/model';
import { getListVendorsQueryOptions } from '../../api/procurementHub/generated/endpoints';
import type { LookupResult } from '../batches/productLookup';
import { hostOf } from '../catalog/fillRule';

/**
 * The supplier company that is the store of a lookup: the one its vendor is linked to, else one with the store's name or
 * alias. Null when there is none, or the catalog or the vendors cannot be read.
 */
export async function findStoreCompany(qc: QueryClient, r: LookupResult): Promise<Company | null> {
  try {
    if (r.vendorId) {
      const { items } = await qc.fetchQuery({ ...getListVendorsQueryOptions(), staleTime: 60_000 });
      const id = items.find((v) => v.id === r.vendorId)?.partbookCompanyId;
      if (id) {
        const linked = await qc.fetchQuery({ ...getGetCompanyQueryOptions(id), staleTime: 60_000 });
        if (linked.isSupplier) return linked;
      }
    }
  } catch {
    // The name may still find it.
  }
  const name = r.vendorName.trim();
  if (!name) return null;
  try {
    const { items } = await qc.fetchQuery({ ...getListCompaniesQueryOptions({ q: name, isSupplier: true, limit: 200 }), staleTime: 60_000 });
    const wanted = name.toLowerCase();
    const found = items.find((c) => [c.name, ...c.aliases].some((n) => n.toLowerCase() === wanted)) ?? null;
    // So the picker has its name at once.
    if (found) qc.setQueryData(getGetCompanyQueryKey(found.id), found);
    return found;
  } catch {
    return null;
  }
}

/** A supplier part the catalog already has. */
export interface Existing {
  partId: string;
  name: string;
}

/**
 * The part that already has this product as a supplier part: the same SKU of the same company or at the same host
 * (another store may use the SKU for something else). Null also when the catalog cannot be read.
 */
export async function findInCatalog(qc: QueryClient, r: LookupResult, companyId: string | undefined): Promise<Existing | null> {
  const sku = r.sku.trim();
  if (!sku) return null;
  try {
    const { items } = await qc.fetchQuery({ ...getListSupplierPartsQueryOptions({ sku, include: 'part', limit: 50 }), staleTime: 0 });
    const found = items.find((s) => {
      if (s.companyId === companyId) return true;
      const [theirs, asked] = [hostOf(s.url), hostOf(r.url)];
      // Without both addresses, only an unknown company leaves it possible.
      return theirs && asked ? theirs === asked : !companyId;
    });
    return found?.part ? { partId: found.partId, name: found.part.name } : null;
  } catch {
    return null;
  }
}
