import { ApiError } from '@team6083/ui';
import type { SupplierPart } from '../../api/partbook/generated/model';
import type { components } from '../../api/procurementHub/schema';
import type { useHubApi } from '../../api/procurementHub/useHubApi';
import { hostOf, type Field } from '../catalog/fillRule';

export type LookupResult = components['schemas']['LookupResult'];

/** Item request field names recorded server side in `lookup.autoFilledFields`. */
export type LookupField = 'name' | 'vendorId' | 'sku' | 'estimatedUnitPrice' | 'productUrl';

/** The request's name of each filled field. */
export const LOOKUP_FIELD: Record<Exclude<Field, 'gtin' | 'unitsPerPack'>, LookupField> = { name: 'name', vendor: 'vendorId', sku: 'sku', price: 'estimatedUnitPrice', productUrl: 'productUrl' };

/** The only provider today; /meta does not say which one is configured. */
export const LOOKUP_PROVIDER = 'partfinder';

/** Whether the answer to a SKU is the supplier part's product: the same SKU, and not from another store that uses it too. */
export function isSameProduct(r: LookupResult, sku: string, url: string | null | undefined): boolean {
  const [asked, answered] = [hostOf(url), hostOf(r.url)];
  return r.sku.trim().toLowerCase() === sku.toLowerCase() && (!asked || !answered || asked === answered);
}

/**
 * Looks up a supplier part chosen from the catalog, for its price: by its SKU, else (no SKU, nothing found, or another
 * product) by its address. Null when there is nothing to ask with or the lookup finds nothing or fails.
 */
export async function lookupSupplierPart(api: ReturnType<typeof useHubApi>, { url, sku }: Pick<SupplierPart, 'url' | 'sku'>): Promise<LookupResult | null> {
  const ask = (q: string) => api.get<LookupResult>('/lookup', { query: { q } });
  const code = sku?.trim();
  try {
    if (code) {
      try {
        const r = await ask(code);
        if (isSameProduct(r, code, url)) return r;
      } catch (e) {
        // A busy or unreachable lookup is not asked a second time.
        if (!(e instanceof ApiError && e.code === 'lookup_not_found')) throw e;
      }
    }
    return url ? await ask(url) : null;
  } catch {
    return null;
  }
}
