import { z } from 'zod';
import type {
  ManufacturerPart,
  ManufacturerPartCreate,
  ManufacturerPartPatch,
  PairedSupplierPartCreate,
  SupplierPart,
  SupplierPartCreate,
  SupplierPartPatch,
} from '../../api/partbook/generated/model';
import { requiredText } from '../../components/ui/form';
import { safeHttpUrl } from '../../lib/safeHttpUrl';
import { barcodeProblem, compactBarcode } from './barcode';
import { isPositiveNumber } from './numbers';

const url = z.string().trim().max(2000, 'common:validation.tooLong').refine((v) => v === '' || safeHttpUrl(v) !== undefined, 'common:validation.url');
const description = z.string().max(2000, 'common:validation.tooLong');

const BARCODE_MESSAGES = { digits: 'parts:barcodeDigits', length: 'parts:barcodeLength', zeros: 'parts:barcodeZeros', checkDigit: 'parts:barcodeCheckDigit' };
const barcode = z.string().transform(compactBarcode).superRefine((v, ctx) => {
  const problem = v ? barcodeProblem(v) : undefined;
  if (problem) ctx.addIssue({ code: 'custom', message: BARCODE_MESSAGES[problem] });
});

/** Manufacturer part: who makes it (a company that is a manufacturer) and its manufacturer part number. */
export const manufacturerPartSchema = z.object({
  companyId: z.string().min(1, 'common:validation.required'),
  mpn: requiredText(100),
  url,
  description,
});
export type ManufacturerPartValues = z.infer<typeof manufacturerPartSchema>;

export function manufacturerPartValues(m: ManufacturerPart | null): ManufacturerPartValues {
  return { companyId: m?.companyId ?? '', mpn: m?.mpn ?? '', url: m?.url ?? '', description: m?.description ?? '' };
}

/** With `supplier`, the supplier part of the same company is created along with it. */
export function manufacturerPartCreateBody(v: ManufacturerPartValues, supplier?: SupplierPartValues): ManufacturerPartCreate {
  return {
    ...(supplier ? { supplierPart: pairedSupplierPartBody(supplier) } : {}),
    companyId: v.companyId,
    mpn: v.mpn.trim(),
    url: v.url.trim() || null,
    ...(v.description.trim() ? { description: v.description.trim() } : {}),
  };
}

/** Only the fields that differ; an emptied url or description is cleared with null. */
export function manufacturerPartPatchBody(m: ManufacturerPart, v: ManufacturerPartValues): ManufacturerPartPatch {
  const patch: ManufacturerPartPatch = {};
  if (v.companyId !== m.companyId) patch.companyId = v.companyId;
  if (v.mpn.trim() !== m.mpn) patch.mpn = v.mpn.trim();
  if ((v.url.trim() || null) !== m.url) patch.url = v.url.trim() || null;
  if (v.description.trim() !== m.description) patch.description = v.description.trim() || null;
  return patch;
}

export function manufacturerPartField(field: string): keyof ManufacturerPartValues | undefined {
  return field in manufacturerPartSchema.shape ? (field as keyof ManufacturerPartValues) : undefined;
}

/** Supplier part: who sells it, with an sku and/or a link, its pack size and optionally the manufacturer part it is. */
export const supplierPartSchema = z
  .object({
    companyId: z.string().min(1, 'common:validation.required'),
    manufacturerPartId: z.string(),
    sku: z.string().trim().max(100, 'common:validation.tooLong'),
    url,
    gtin: barcode,
    packQuantity: z.string().trim().refine(isPositiveNumber, 'parts:packQuantityInvalid'),
    /** '' follows the part's unit. */
    packUnit: z.string(),
    description,
  })
  .superRefine((v, ctx) => {
    if (!v.sku && !v.url) ctx.addIssue({ code: 'custom', path: ['sku'], message: 'parts:skuOrUrl' });
  });
export type SupplierPartValues = z.infer<typeof supplierPartSchema>;

/**
 * The fields of a new supplier part that a manufacturer part already tells: the same company when it is also a supplier
 * (otherwise the user chooses), the manufacturer part itself, its MPN as the SKU, its URL and description.
 */
export function supplierPartPrefill(m: ManufacturerPart, companyIsSupplier: boolean): Partial<SupplierPartValues> {
  return {
    companyId: companyIsSupplier ? m.companyId : '',
    manufacturerPartId: m.id,
    sku: m.mpn,
    url: m.url ?? '',
    description: m.description ?? '',
  };
}

export function supplierPartValues(s: SupplierPart | null, prefill: Partial<SupplierPartValues> = {}): SupplierPartValues {
  return {
    ...supplierPartValuesOf(s),
    ...(s ? {} : prefill),
  };
}

function supplierPartValuesOf(s: SupplierPart | null): SupplierPartValues {
  return {
    companyId: s?.companyId ?? '',
    manufacturerPartId: s?.manufacturerPartId ?? '',
    sku: s?.sku ?? '',
    url: s?.url ?? '',
    gtin: s?.gtin ?? '',
    packQuantity: s?.packQuantity ?? '1',
    packUnit: s?.packUnit ?? '',
    description: s?.description ?? '',
  };
}

export function supplierPartCreateBody(v: SupplierPartValues): SupplierPartCreate {
  return {
    companyId: v.companyId,
    manufacturerPartId: v.manufacturerPartId || null,
    sku: v.sku.trim() || null,
    url: v.url.trim() || null,
    // Sent only when set or changed: a server older than the field refuses it (and sends none).
    ...(v.gtin ? { gtin: v.gtin } : {}),
    packQuantity: v.packQuantity.trim(),
    packUnit: v.packUnit || null,
    ...(v.description.trim() ? { description: v.description.trim() } : {}),
  };
}

/** The `supplierPart` of a manufacturer part create: its company and manufacturer part are the outer object's. */
function pairedSupplierPartBody(v: SupplierPartValues): PairedSupplierPartCreate {
  const body: Partial<SupplierPartCreate> = supplierPartCreateBody(v);
  delete body.companyId;
  delete body.manufacturerPartId;
  return body;
}

/** The supplier part field of an error path `supplierPart.<field>`. */
export function pairedSupplierPartField(field: string): keyof SupplierPartValues | undefined {
  const own = field.startsWith('supplierPart.') ? supplierPartField(field.slice('supplierPart.'.length)) : undefined;
  return own === 'companyId' || own === 'manufacturerPartId' ? undefined : own;
}

export function supplierPartPatchBody(s: SupplierPart, v: SupplierPartValues): SupplierPartPatch {
  const patch: SupplierPartPatch = {};
  if (v.companyId !== s.companyId) patch.companyId = v.companyId;
  if ((v.manufacturerPartId || null) !== s.manufacturerPartId) patch.manufacturerPartId = v.manufacturerPartId || null;
  if ((v.sku.trim() || null) !== s.sku) patch.sku = v.sku.trim() || null;
  if ((v.url.trim() || null) !== s.url) patch.url = v.url.trim() || null;
  if ((v.gtin || null) !== (s.gtin ?? null)) patch.gtin = v.gtin || null;
  if (v.packQuantity.trim() !== s.packQuantity) patch.packQuantity = v.packQuantity.trim();
  if ((v.packUnit || null) !== s.packUnit) patch.packUnit = v.packUnit || null;
  if (v.description.trim() !== s.description) patch.description = v.description.trim() || null;
  return patch;
}

export function supplierPartField(field: string): keyof SupplierPartValues | undefined {
  return field in supplierPartSchema.shape ? (field as keyof SupplierPartValues) : undefined;
}
