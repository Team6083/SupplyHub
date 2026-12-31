/* What the parts catalog says about a product, as the values of a purchase. */
import type { SupplierPart } from '../../api/partbook/generated/model';
import type { Vendor } from '../../api/procurementHub/types';
import { barcodeProblem } from '../parts/barcode';

/** A supplier part with the name of its company. */
export interface CatalogOffer {
  supplierPart: SupplierPart;
  companyName: string;
}

/** A chosen part, with the supplier part when there is one. */
export interface PartPick {
  name: string;
  unit: string | null;
  offer?: CatalogOffer;
}

/** `vendorId` is null when no active vendor is linked to the company: `vendorName` then holds the company's name. */
export function catalogProduct(name: string, offer: CatalogOffer | undefined, vendors: readonly Pick<Vendor, 'id' | 'active' | 'partbookCompanyId'>[]) {
  const vendor = offer && vendors.find((v) => v.active && v.partbookCompanyId === offer.supplierPart.companyId);
  return {
    name,
    vendorId: vendor?.id ?? null,
    vendorName: vendor ? '' : offer?.companyName ?? '',
    sku: offer?.supplierPart.sku ?? '',
    url: offer?.supplierPart.url ?? '',
  };
}

/** The size of the pack that one unit of the SKU is, or null when it is one. A hint in words: quantities are never converted by it. */
export function packSize(supplierPart: Pick<SupplierPart, 'packQuantity' | 'packUnit'>, partUnit: string | null): string | null {
  if (/^1(\.0*)?$/.test(supplierPart.packQuantity)) return null;
  const unit = supplierPart.packUnit ?? partUnit;
  return unit ? `${supplierPart.packQuantity} ${unit}` : supplierPart.packQuantity;
}

/** The largest pack size an order line takes. */
export const MAX_UNITS_PER_PACK = 1_000_000;

/**
 * The pack size as an order line's units per pack: a whole number above 1 that a line can take, counted in the part's own unit. Null
 * otherwise. A `packUnit` of null follows the part's unit.
 */
export function unitsPerPack(supplierPart: Pick<SupplierPart, 'packQuantity' | 'packUnit'>, partUnit: string | null): string | null {
  const whole = /^(\d+)(\.0*)?$/.exec(supplierPart.packQuantity)?.[1];
  const size = Number(whole);
  if (!(size >= 2 && size <= MAX_UNITS_PER_PACK)) return null;
  return supplierPart.packUnit === null || supplierPart.packUnit === partUnit ? String(size) : null;
}

/** Whether `text` is this barcode, in any of its lengths. */
export function isGtin(text: string, gtin: string | null): boolean {
  return !!gtin && !barcodeProblem(text) && text.padStart(14, '0') === gtin.padStart(14, '0');
}

/** The supplier parts whose SKU or barcode is exactly `text`. */
export function exactOffers(offers: CatalogOffer[], text: string): CatalogOffer[] {
  const sku = text.toLowerCase();
  return offers.filter((o) => o.supplierPart.sku?.toLowerCase() === sku || isGtin(text, o.supplierPart.gtin));
}
