import type { ListPartsParams, TrackingMode } from '../../api/partbook/generated/model';
import { paths } from '../../paths';
import { barcodeSearchText } from './barcode';

/** A yes/no filter: '' for "any". */
export type Tri = '' | 'true' | 'false';
export type StatusFilter = 'active' | 'inactive' | 'all';

/** One parameter filter of a template: equality, or an inclusive range (number templates). */
export interface ParamFilter {
  eq?: string;
  min?: string;
  max?: string;
}

/** Everything the part search can be narrowed and ordered by; it lives in the URL query string. */
export interface PartFilters {
  q: string;
  categoryId: string;
  includeSubcategories: boolean;
  status: StatusFilter;
  isTemplate: Tri;
  isVirtual: Tri;
  isPurchaseable: Tri;
  trackingMode: '' | TrackingMode;
  missingParameters: Tri;
  /** Only the variants of this template part. */
  variantOf: string;
  /** Variants have rows of their own instead of being counted in their template part's row. */
  separateVariants: boolean;
  /** `name`, `-updatedAt` or `param.{templateId}`. */
  sort: string;
  /** By template id. */
  params: Record<string, ParamFilter>;
}

export const DEFAULT_SORT = 'name';
export const emptyFilters: PartFilters = {
  q: '',
  categoryId: '',
  includeSubcategories: true,
  status: 'active',
  isTemplate: '',
  isVirtual: '',
  isPurchaseable: '',
  trackingMode: '',
  missingParameters: '',
  variantOf: '',
  separateVariants: false,
  sort: DEFAULT_SORT,
  params: {},
};

const TRACKING: readonly string[] = ['serialized', 'quantity', 'packaged'];
const STATUSES: readonly string[] = ['active', 'inactive', 'all'];
const ID = /^[0-9a-f]{24}$/;
const PARAM_KEY = /^param\.([0-9a-f]{24})(\.min|\.max)?$/;
const SORT = /^(name|-updatedAt|param\.[0-9a-f]{24})$/;

const tri = (v: string | null): Tri => (v === 'true' || v === 'false' ? v : '');

/**
 * The filters in a URL query string. The names are the API's own, except `variants=separate` (`q`, `categoryId`, `includeSubcategories`, `status`,
 * `param.{templateId}`, `param.{templateId}.min`, ...), a value that is not valid for its filter is ignored, and a filter
 * at its default is not in the URL.
 */
export function parseFilters(search: URLSearchParams): PartFilters {
  const params: Record<string, ParamFilter> = {};
  for (const [key, value] of search) {
    const m = PARAM_KEY.exec(key);
    if (!m || value.trim() === '') continue;
    const id = m[1]!;
    const f = (params[id] ??= {});
    if (m[2] === '.min') f.min = value;
    else if (m[2] === '.max') f.max = value;
    else f.eq = value;
  }
  const categoryId = search.get('categoryId') ?? '';
  const status = search.get('status') ?? '';
  const trackingMode = search.get('trackingMode') ?? '';
  const sort = search.get('sort') ?? '';
  const variantOf = search.get('variantOf') ?? '';
  return {
    q: search.get('q') ?? '',
    categoryId: ID.test(categoryId) ? categoryId : '',
    includeSubcategories: search.get('includeSubcategories') !== 'false',
    status: STATUSES.includes(status) ? (status as StatusFilter) : 'active',
    isTemplate: tri(search.get('isTemplate')),
    isVirtual: tri(search.get('isVirtual')),
    isPurchaseable: tri(search.get('isPurchaseable')),
    trackingMode: TRACKING.includes(trackingMode) ? (trackingMode as TrackingMode) : '',
    missingParameters: tri(search.get('missingParameters')),
    variantOf: ID.test(variantOf) ? variantOf : '',
    // The variants of one part are listed one per row anyway.
    separateVariants: !ID.test(variantOf) && search.get('variants') === 'separate',
    sort: SORT.test(sort) ? sort : DEFAULT_SORT,
    params,
  };
}

/** The query string of the filters (parseFilters' inverse); keys are in a fixed order so equal filters give equal URLs. */
export function toSearchParams(f: PartFilters): URLSearchParams {
  const s = new URLSearchParams();
  if (f.q.trim()) s.set('q', f.q.trim());
  if (f.categoryId) s.set('categoryId', f.categoryId);
  if (f.categoryId && !f.includeSubcategories) s.set('includeSubcategories', 'false');
  if (f.status !== 'active') s.set('status', f.status);
  if (f.isTemplate) s.set('isTemplate', f.isTemplate);
  if (f.isVirtual) s.set('isVirtual', f.isVirtual);
  if (f.isPurchaseable) s.set('isPurchaseable', f.isPurchaseable);
  if (f.trackingMode) s.set('trackingMode', f.trackingMode);
  if (f.missingParameters) s.set('missingParameters', f.missingParameters);
  if (f.variantOf) s.set('variantOf', f.variantOf);
  if (f.separateVariants) s.set('variants', 'separate');
  if (f.sort !== DEFAULT_SORT) s.set('sort', f.sort);
  for (const [id, p] of Object.entries(f.params).sort(([a], [b]) => a.localeCompare(b))) {
    if (p.eq?.trim()) s.set(`param.${id}`, p.eq.trim());
    if (p.min?.trim()) s.set(`param.${id}.min`, p.min.trim());
    if (p.max?.trim()) s.set(`param.${id}.max`, p.max.trim());
  }
  return s;
}

/** The URL of the part list with these filters. */
export function partListPath(f: PartFilters): string {
  return `${paths.parts}?${toSearchParams(f)}`;
}

/** GET /parts's parameters for the filters (the dynamic `param.*` names are not in the generated type). */
export type PartsQuery = ListPartsParams & Record<`param.${string}`, string>;

export function toListParams(f: PartFilters): PartsQuery {
  const bool = (v: Tri) => (v === '' ? undefined : v === 'true');
  const q: PartsQuery = {
    q: barcodeSearchText(f.q.trim()) || undefined,
    categoryId: f.categoryId || undefined,
    // Only meaningful (and only sent) with a category.
    includeSubcategories: f.categoryId && !f.includeSubcategories ? false : undefined,
    status: f.status === 'active' ? undefined : f.status,
    isTemplate: bool(f.isTemplate),
    isVirtual: bool(f.isVirtual),
    isPurchaseable: bool(f.isPurchaseable),
    trackingMode: f.trackingMode || undefined,
    missingParameters: bool(f.missingParameters),
    variantOf: f.variantOf || undefined,
    // The server refuses it with `variantOf`; someone leaving template parts out does not want rows of them.
    groupVariants: f.separateVariants || f.variantOf || f.isTemplate === 'false' ? undefined : true,
    // Also `name`: the server's own default is by relevance when there is a search text.
    sort: f.sort,
  };
  for (const [id, p] of Object.entries(f.params)) {
    if (p.eq?.trim()) q[`param.${id}`] = p.eq.trim();
    if (p.min?.trim()) q[`param.${id}.min`] = p.min.trim();
    if (p.max?.trim()) q[`param.${id}.max`] = p.max.trim();
  }
  return q;
}

/** How many filters (not the search text, the category or the sort) are set, for the filter button's badge. */
export function activeFilterCount(f: PartFilters): number {
  const paramCount = Object.values(f.params).reduce((n, p) => n + [p.eq, p.min, p.max].filter((v) => v?.trim()).length, 0);
  return (
    [f.isTemplate, f.isVirtual, f.isPurchaseable, f.trackingMode, f.missingParameters, f.variantOf, f.separateVariants].filter(Boolean).length +
    (f.status !== 'active' ? 1 : 0) +
    (f.categoryId && !f.includeSubcategories ? 1 : 0) +
    paramCount
  );
}

/**
 * The filters with the category changed: parameter filters and a parameter sort belong to the old category's templates,
 * and `variantOf` to a part of the old category.
 */
export function withCategory(f: PartFilters, categoryId: string): PartFilters {
  return { ...f, categoryId, variantOf: '', params: {}, sort: f.sort.startsWith('param.') ? DEFAULT_SORT : f.sort };
}

/**
 * The list of one template part's variants. When some match, the search and the filters stay; when none does, only the
 * status filter stays (with the category and the sort), or the list would be empty.
 */
export function withVariantsOf(f: PartFilters, variantOf: string, matching: number): PartFilters {
  const base = matching > 0 ? f : { ...emptyFilters, categoryId: f.categoryId, status: f.status, sort: f.sort };
  return { ...base, variantOf, separateVariants: false };
}

/** The column the URL's `sort` stands for, as a table header shows it: `name` ascending, `-updatedAt` newest first, `param.{id}` ascending. */
export function tableSortOf(sort: string): { key: string; direction: 'asc' | 'desc' } {
  if (sort === '-updatedAt') return { key: 'updatedAt', direction: 'desc' };
  if (sort.startsWith('param.')) return { key: sort, direction: 'asc' };
  return { key: 'name', direction: 'asc' };
}

/**
 * The `sort` a header click asks for. The API has one direction per key (name A to Z, newest first, a parameter low to
 * high), so a click that would only flip the direction of the sort already applied goes back to the default (by name).
 */
export function sortOfTable(by: { key: string; direction: 'asc' | 'desc' } | null, current: string): string {
  if (!by) return DEFAULT_SORT;
  const wanted = by.key === 'updatedAt' ? '-updatedAt' : by.key === 'name' ? DEFAULT_SORT : by.key;
  return wanted === current && by.direction !== tableSortOf(current).direction ? DEFAULT_SORT : wanted;
}
