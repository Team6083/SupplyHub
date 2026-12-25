import type { TFunction } from 'i18next';
import type { ParameterTemplate } from '../../api/partbook/generated/model';
import { paths } from '../../paths';
import type { ParamFilter, PartFilters } from './partFilters';

export interface AppliedFilter {
  key: string;
  label: string;
  /** The page of what the filter names. */
  to?: string;
  /** The filters with this one reset. */
  without: PartFilters;
}

/**
 * One entry per filter that is set, apart from the search text and the category (shown in the search box and the tree).
 * A parameter filter waits for its template, and `variantOf` for the name of its part: an id is never shown.
 */
export function appliedFilters(t: TFunction<'parts'>, f: PartFilters, templates: ReadonlyMap<string, ParameterTemplate>, variantOfName?: string): AppliedFilter[] {
  const out: AppliedFilter[] = [];
  const add = (key: string, label: string, patch: Partial<PartFilters>, to?: string) => out.push({ key, label, to, without: { ...f, ...patch } });
  const named = (label: string, value: string) => t('chips.value', { label, value });

  if (f.variantOf && variantOfName !== undefined) add('variantOf', t('chips.variantsOf', { name: variantOfName }), { variantOf: '' }, paths.part(f.variantOf));
  if (f.separateVariants) add('separateVariants', t('filters.separateVariants'), { separateVariants: false });
  if (f.status !== 'active') add('status', named(t('statusLabel'), t(`statusOptions.${f.status}`)), { status: 'active' });
  for (const key of ['isTemplate', 'isVirtual', 'isPurchaseable'] as const) {
    if (f[key]) add(key, named(t(`flagLabels.${key}`), t(f[key] === 'true' ? 'filters.yes' : 'filters.no')), { [key]: '' });
  }
  if (f.trackingMode) add('trackingMode', named(t('trackingMode'), t(`tracking.${f.trackingMode}`)), { trackingMode: '' });
  if (f.missingParameters) {
    add('missingParameters', named(t('filters.missingParameters'), t(f.missingParameters === 'true' ? 'filters.yes' : 'filters.no')), { missingParameters: '' });
  }
  if (f.categoryId && !f.includeSubcategories) add('includeSubcategories', t('chips.withoutSubcategories'), { includeSubcategories: true });

  for (const [id, filter] of Object.entries(f.params)) {
    const template = templates.get(id);
    if (!template) continue;
    // As typed: a number without its unit is refused by the server, so the chip must not add one.
    const shown = (v: string) => (template.type === 'boolean' && (v === 'true' || v === 'false') ? t(`boolean.${v}`) : v);
    for (const part of ['eq', 'min', 'max'] as const) {
      const value = filter[part]?.trim();
      if (!value) continue;
      const rest: ParamFilter = { ...filter };
      delete rest[part];
      const label = part === 'eq' ? named(template.name, shown(value)) : t(`chips.${part}`, { name: template.name, value: shown(value) });
      add(`param.${id}.${part}`, label, { params: { ...f.params, [id]: rest } });
    }
  }
  return out;
}
