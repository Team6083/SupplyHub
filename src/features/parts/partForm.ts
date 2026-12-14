import { z } from 'zod';
import type { Part, PartCreate, PartPatch } from '../../api/partbook/generated/model';
import { requiredText } from '../../components/ui/form';

export const TRACKING_MODES = ['quantity', 'serialized', 'packaged'] as const;

export const partSchema = z.object({
  name: requiredText(200),
  description: z.string().max(2000, 'common:validation.tooLong'),
  categoryId: z.string().min(1, 'common:validation.required'),
  /** '' counts in pieces (null). */
  unit: z.string(),
  trackingMode: z.enum(TRACKING_MODES),
  isTemplate: z.boolean(),
  isVirtual: z.boolean(),
  isPurchaseable: z.boolean(),
  isAssembly: z.boolean(),
});

export type PartValues = z.infer<typeof partSchema>;

/** The form's values for a part, or the defaults of a new one (partbook's own: counted in quantity, purchaseable). */
export function partValues(p: Part | null, defaults: Partial<PartValues> = {}): PartValues {
  return {
    name: p?.name ?? '',
    description: p?.description ?? '',
    categoryId: p?.categoryId ?? '',
    unit: p?.unit ?? '',
    trackingMode: p?.trackingMode ?? 'quantity',
    isTemplate: p?.isTemplate ?? false,
    isVirtual: p?.isVirtual ?? false,
    isPurchaseable: p?.isPurchaseable ?? true,
    isAssembly: p?.isAssembly ?? false,
    ...defaults,
  };
}

/** A parameter value as typed: the text and, for a number whose template has a unit, the chosen unit. */
export interface ParamInput {
  value: string;
  unit: string;
}

/** The body of POST /parts. Without an own category-compatible description, empty optional fields are left out. */
export function createBody(v: PartValues, variantOfId?: string): PartCreate {
  return {
    name: v.name.trim(),
    ...(v.description.trim() ? { description: v.description.trim() } : {}),
    categoryId: v.categoryId,
    unit: v.unit || null,
    trackingMode: v.trackingMode,
    isTemplate: v.isTemplate,
    isVirtual: v.isVirtual,
    isPurchaseable: v.isPurchaseable,
    isAssembly: v.isAssembly,
    ...(variantOfId ? { variantOfId } : {}),
  };
}

/**
 * A PATCH with only the fields that differ from `part` (`status` and `parameters` are never in a patch). A variant's
 * category is not editable, so it is never sent for one.
 */
export function patchBody(part: Part, v: PartValues): PartPatch {
  const patch: PartPatch = {};
  const name = v.name.trim();
  const description = v.description.trim();
  if (name !== part.name) patch.name = name;
  if (description !== part.description) patch.description = description || null;
  if (part.variantOfId === null && v.categoryId !== part.categoryId) patch.categoryId = v.categoryId;
  if ((v.unit || null) !== part.unit) patch.unit = v.unit || null;
  if (v.trackingMode !== part.trackingMode) patch.trackingMode = v.trackingMode;
  if (v.isTemplate !== part.isTemplate) patch.isTemplate = v.isTemplate;
  if (v.isVirtual !== part.isVirtual) patch.isVirtual = v.isVirtual;
  if (v.isPurchaseable !== part.isPurchaseable) patch.isPurchaseable = v.isPurchaseable;
  if (v.isAssembly !== part.isAssembly) patch.isAssembly = v.isAssembly;
  return patch;
}

/** The form field a server field error (a JSON path of PartCreate/PartPatch) belongs to. */
export function partField(field: string): keyof PartValues | undefined {
  const base = field.replace(/\[\d+\]$/, '');
  return base in partSchema.shape ? (base as keyof PartValues) : undefined;
}

