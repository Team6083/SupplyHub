import { z } from 'zod';
import type { ParameterTemplate, Part, PartCreate, PartPatch } from '../../api/partbook/generated/model';
import { requiredText } from '../../components/ui/form';
import { isImageLink } from '../../lib/safeHttpUrl';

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
  /** '' is no image of its own. */
  imageUrl: z.string().trim().max(2048, 'common:validation.tooLong').refine((v) => !v || isImageLink(v), 'parts:image.urlInvalid'),
  /** Goes with the link: without one it is not sent. */
  imageAlt: z.string().trim(),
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
    // Its own image only: one inherited from the template part is not written as its own.
    imageUrl: p?.images?.[0]?.url ?? '',
    imageAlt: p?.images?.[0]?.alt ?? '',
    ...defaults,
  };
}

/** A parameter value as typed: the text and, for a number whose template has a unit, the chosen unit. */
export interface ParamInput {
  value: string;
  unit: string;
}

/** A typed parameter as the API takes it, null when nothing is typed. Only a number whose template has a unit sends one. */
export function paramBody(template: ParameterTemplate, input: ParamInput): { value: string; unit?: string } | null {
  const value = input.value.trim();
  if (!value) return null;
  return { value, ...(template.type === 'number' && template.unit ? { unit: input.unit || template.unit } : {}) };
}

/** The part's own images as typed. */
const images = (v: PartValues) => (v.imageUrl.trim() ? [{ url: v.imageUrl.trim(), alt: v.imageAlt.trim() || null }] : []);

/** The body of POST /parts. Empty optional fields and parameters are left out. */
export function createBody(
  v: PartValues,
  variantOfId?: string,
  params: readonly { template: ParameterTemplate; input: ParamInput | undefined }[] = [],
): PartCreate {
  const parameters = params.flatMap(({ template, input }) => {
    const body = input && paramBody(template, input);
    return body ? [{ templateId: template.id, ...body }] : [];
  });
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
    ...(v.imageUrl.trim() ? { images: images(v) } : {}),
    ...(parameters.length ? { parameters } : {}),
  };
}

/** The template a server field error such as `parameters[1].value` is about: the index is into the array that was sent. */
export function parameterField(field: string, sent: PartCreate['parameters']): string | undefined {
  const index = /^parameters\[(\d+)\](\.value|\.unit)?$/.exec(field)?.[1];
  return index === undefined ? undefined : sent?.[Number(index)]?.templateId;
}

/** What a template part's variants fill in. Parts of the older API have no list. */
export const variantList = (part: Part): string[] => (part.variantParameters as string[] | undefined) ?? [];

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
  // Only a template part has a list, so it has to go in the same patch.
  if (part.isTemplate && !v.isTemplate && variantList(part).length > 0) patch.variantParameters = [];
  if (v.isVirtual !== part.isVirtual) patch.isVirtual = v.isVirtual;
  if (v.isPurchaseable !== part.isPurchaseable) patch.isPurchaseable = v.isPurchaseable;
  if (v.isAssembly !== part.isAssembly) patch.isAssembly = v.isAssembly;
  const [image] = images(v);
  const own = part.images?.[0];
  if (image?.url !== own?.url || (image?.alt ?? null) !== (own?.alt?.trim() || null)) patch.images = images(v);
  return patch;
}

/** The form field a server field error (a JSON path of PartCreate/PartPatch) belongs to. */
export function partField(field: string): keyof PartValues | undefined {
  const image = /^images(?:\[0\](?:\.(url|alt))?)?$/.exec(field);
  if (image) return image[1] === 'alt' ? 'imageAlt' : 'imageUrl';
  const base = field.replace(/\[\d+\]$/, '');
  return base in partSchema.shape ? (base as keyof PartValues) : undefined;
}

