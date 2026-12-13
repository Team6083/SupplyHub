import { z } from 'zod';
import type { ParameterTemplate, Part, PartCreate, PartPatch, ParameterValueInput } from '../../api/partbook/generated/model';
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

/**
 * The values to send for a new part: only the templates with a typed value. A number of a template with a unit
 * carries a unit (the one picked, else the template's own); every other kind sends none.
 */
export function parameterBodies(templates: readonly ParameterTemplate[], inputs: Readonly<Record<string, ParamInput>>): ParameterValueInput[] {
  return templates.flatMap((t) => {
    const input = inputs[t.id];
    const value = input?.value.trim();
    if (!input || !value) return [];
    return [{ templateId: t.id, value, ...(t.type === 'number' && t.unit ? { unit: input.unit || t.unit } : {}) }];
  });
}

/** The body of POST /parts. Without an own category-compatible description, empty optional fields are left out. */
export function createBody(v: PartValues, parameters: ParameterValueInput[], variantOfId?: string): PartCreate {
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
    ...(parameters.length > 0 ? { parameters } : {}),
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

/**
 * The parameter a server field error (`parameters[2].value`) belongs to: index into the list that was sent, mapped to
 * the template id; undefined when it is not about a parameter.
 */
export function parameterOfField(field: string, sent: readonly ParameterValueInput[]): string | undefined {
  const m = /^parameters\[(\d+)\]/.exec(field);
  return m ? sent[Number(m[1])]?.templateId : undefined;
}
