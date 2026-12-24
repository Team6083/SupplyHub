import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  getListCompaniesQueryKey,
  listCompanies,
  useGetCategoryParameters,
  useGetCompany,
  useGetExternalSource,
  useGetPart,
  useListCategories,
  useListParameterTemplates,
  useListUnits,
} from '../../api/partbook/generated/endpoints';
import type { Company, ParameterTemplate, Unit } from '../../api/partbook/generated/model';

/** Reference data (categories, templates, units) changes rarely: it is not asked again for a few minutes. */
const REFERENCE = { staleTime: 5 * 60_000 };
/** A record shown by name inside another page: one request per distinct id, shared by every row that names it. */
const LOOKUP = { staleTime: 60_000 };

export const useCategories = () => {
  const q = useListCategories({ query: REFERENCE });
  return { ...q, categories: useMemo(() => q.data?.items ?? [], [q.data]) };
};

export const useUnits = () => {
  const q = useListUnits({ query: REFERENCE });
  return { ...q, units: useMemo(() => q.data?.items ?? [], [q.data]) };
};

/** The external source that manages a record (for the URL of its files); off without a name. */
export const useExternalSource = (name: string | undefined) =>
  // The generated client does not encode path parameters.
  useGetExternalSource(encodeURIComponent(name ?? ''), { query: { ...REFERENCE, enabled: !!name } });

/** All parameter templates, with a lookup by id. */
export const useTemplates = () => {
  const q = useListParameterTemplates({ query: REFERENCE });
  const templates = useMemo(() => q.data?.items ?? [], [q.data]);
  const byId = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  return { ...q, templates, byId };
};

/** The effective parameter templates of a category (own and inherited bindings), in catalog order; off without a category. */
export const useCategoryParameters = (categoryId: string | undefined) =>
  useGetCategoryParameters(categoryId ?? '', { query: { ...REFERENCE, enabled: !!categoryId } });

/** One part by id for a link or a label elsewhere; cached and shared. */
export const usePartLookup = (id: string | null | undefined) => useGetPart(id ?? '', { query: { ...LOOKUP, enabled: !!id } });

/** One company by id for a link or a label elsewhere; cached and shared. */
export const useCompanyLookup = (id: string | null | undefined) => useGetCompany(id ?? '', { query: { ...LOOKUP, enabled: !!id } });

/** The units that measure the same thing as `symbol` (what a value or pack of a template or part in that unit may use). */
export function compatibleUnits(units: readonly Unit[], symbol: string | null | undefined): Unit[] {
  const category = units.find((u) => u.symbol === symbol)?.category;
  return category ? units.filter((u) => u.category === category) : [];
}

/** The label of a template in a list of templates, or its id while the templates load. */
export const templateName = (byId: Map<string, ParameterTemplate>, id: string) => byId.get(id)?.name ?? id;

/** A parameter template a category asks for, and whether it is required there. */
export interface CategoryTemplate {
  template: ParameterTemplate;
  required: boolean;
}

/** The templates of a category's effective parameters (own and inherited), in catalog order, with their definitions. */
export function useCategoryTemplates(categoryId: string | undefined) {
  const bindings = useCategoryParameters(categoryId);
  const { byId, isPending: templatesPending } = useTemplates();
  const rows = useMemo<CategoryTemplate[]>(
    () => (bindings.data?.items ?? []).flatMap((i) => {
      const template = byId.get(i.templateId);
      return template ? [{ template, required: i.required }] : [];
    }),
    [bindings.data, byId],
  );
  return { rows, isPending: !!categoryId && (bindings.isPending || templatesPending), error: bindings.error };
}

/** Every company, all pages: for choosing among those of one external source, which the API cannot filter by. */
export const useAllCompanies = () => {
  const q = useQuery({
    queryKey: [...getListCompaniesQueryKey(), 'all'],
    queryFn: async ({ signal }) => {
      const items: Company[] = [];
      let cursor: string | undefined;
      do {
        const page = await listCompanies({ limit: 200, cursor }, { signal });
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return { items };
    },
    ...REFERENCE,
  });
  return { ...q, companies: useMemo(() => q.data?.items ?? [], [q.data]) };
};
