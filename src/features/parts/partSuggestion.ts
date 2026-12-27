/** Between a part file, the form that suggests a change to it, and what the app shows of the part. Pure. */
import type { Category, ParameterTemplate, Part, Unit } from '../../api/partbook/generated/model';
import type { FileParameter, FilePart } from './partFile';
import { variantList, type ParamInput, type PartValues } from './partForm';

/** The records of one external source by their keys there, which is how its files refer to them. */
export function byKey<T extends { managedBy?: { source: string; key: string } | null }>(records: readonly T[], source: string): Map<string, T> {
  return new Map(records.flatMap((r) => (r.managedBy?.source === source ? [[r.managedBy.key, r] as const] : [])));
}

/** The source's categories with keys for ids, plus a stand-in for a key in the file that the app does not know. */
export function sourceCategories(categories: readonly Category[], source: string, fileCategory: string): Category[] {
  const ours = byKey(categories, source);
  const keyOf = new Map([...ours].map(([key, c]) => [c.id, key]));
  const out = [...ours].map(([key, c]) => ({
    ...c,
    id: key,
    parentId: (c.parentId && keyOf.get(c.parentId)) || null,
    ancestorIds: c.ancestorIds.flatMap((a) => keyOf.get(a) ?? []),
  }));
  if (fileCategory && !ours.has(fileCategory)) {
    out.push({ ...({} as Category), id: fileCategory, name: fileCategory, description: '', parentId: null, ancestorIds: [] });
  }
  return out;
}

/** The form's values for a file; its category is the category's key. */
export const fileValues = (file: FilePart): PartValues => ({
  name: file.name,
  description: file.description,
  categoryId: file.category,
  unit: file.unit,
  trackingMode: file.trackingMode,
  isTemplate: file.isTemplate,
  isVirtual: file.isVirtual,
  isPurchaseable: file.isPurchaseable,
  isAssembly: file.isAssembly,
  // Files have no images: the form does not show these, and they are never written.
  imageUrl: '',
  imageAlt: '',
});

/** The parameter inputs for a file, by template key. */
export const fileInputs = (file: FilePart): Record<string, ParamInput> =>
  Object.fromEntries(file.parameters.map((p) => [p.template, { value: p.value, unit: p.unit }]));

/** The template's own unit, for a number that has one. */
const numberUnit = (template: ParameterTemplate | undefined) => (template?.type === 'number' && template.unit) || '';

function parameter(key: string, old: FileParameter | undefined, input: ParamInput, template: ParameterTemplate | undefined): FileParameter | undefined {
  // Left alone, it stays as the file has it, whatever that is.
  if (old && input.value === old.value && input.unit === old.unit) return old;
  const value = input.value.trim();
  if (!value) return undefined;
  const own = numberUnit(template);
  if (!old) return { template: key, value, unit: own && (input.unit || own) };
  const newValue = value === old.value.trim() ? old.value : value;
  // The unit is rewritten when another one was chosen, or when a changed number has none and needs one.
  const chosen = own && input.unit && input.unit !== (old.unit || own);
  const unit = chosen ? input.unit : newValue !== old.value && !old.unit && own ? own : old.unit;
  return { template: key, value: newValue, unit };
}

/** What the file should say after the form: a field or value that was left alone stays as the file has it. */
export function suggestedPart(
  file: FilePart,
  values: PartValues,
  inputs: Record<string, ParamInput>,
  templates: ReadonlyMap<string, ParameterTemplate>,
): FilePart {
  const name = values.name.trim();
  const description = values.description.trim();
  const old = new Map(file.parameters.map((p) => [p.template, p]));
  const keys = new Set([...old.keys(), ...Object.keys(inputs)]);
  // A template part takes no value for what its variants fill in.
  const listed = new Set(values.isTemplate ? file.variantParameters : []);
  return {
    ...file,
    name: name === file.name.trim() ? file.name : name,
    // A block text ends with a newline, which it keeps.
    description: description === file.description.trim() ? file.description : description && file.description.endsWith('\n') ? `${description}\n` : description,
    category: file.variantOf ? file.category : values.categoryId,
    unit: values.unit,
    trackingMode: values.trackingMode,
    isTemplate: values.isTemplate,
    isVirtual: values.isVirtual,
    isPurchaseable: values.isPurchaseable,
    isAssembly: values.isAssembly,
    // Only a template part has the list.
    variantParameters: file.isTemplate && !values.isTemplate ? [] : file.variantParameters,
    parameters: [...keys].flatMap((key) => {
      if (listed.has(key) && !old.has(key)) return [];
      const input = inputs[key];
      return (input ? parameter(key, old.get(key), input, templates.get(key)) : old.get(key)) ?? [];
    }),
  };
}

interface Catalog {
  categories: readonly Category[];
  templates: readonly ParameterTemplate[];
  units: readonly Unit[];
}

/** Whether the file says something else than the app shows: a change in git that has not been applied yet. */
export function differsFromApp(file: FilePart, part: Part, { categories, templates, units }: Catalog): boolean {
  const unit = (u: string | null | undefined) => (u ? (units.find((x) => x.symbol === u || x.aliases.includes(u))?.symbol ?? u) : '');
  const categoryKey = categories.find((c) => c.id === part.categoryId)?.managedBy?.key;
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const own = (entries: { key: string; value: string; unit: string }[]) =>
    JSON.stringify(entries.map((e) => [e.key, e.value.trim(), e.unit]).sort());
  const app = own(part.parameters.map((p) => ({ key: templateById.get(p.templateId)?.managedBy?.key ?? p.templateId, value: p.value, unit: unit(p.unit) })));
  const written = own(file.parameters.map((p) => {
    const template = templates.find((t) => t.managedBy?.key === p.template && t.managedBy.source === part.managedBy?.source);
    return { key: p.template, value: p.value, unit: unit(p.unit || numberUnit(template)) };
  }));
  const listed = variantList(part).map((id) => templateById.get(id)?.managedBy?.key ?? id);
  return (
    file.name.trim() !== part.name ||
    file.description.trim() !== part.description.trim() ||
    file.category !== categoryKey ||
    unit(file.unit) !== unit(part.unit) ||
    file.trackingMode !== part.trackingMode ||
    file.isTemplate !== part.isTemplate ||
    file.isVirtual !== part.isVirtual ||
    file.isPurchaseable !== part.isPurchaseable ||
    file.isAssembly !== part.isAssembly ||
    JSON.stringify(listed) !== JSON.stringify(file.variantParameters) ||
    app !== written
  );
}
