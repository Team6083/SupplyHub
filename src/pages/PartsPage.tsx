import { Flex, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FilterBar, TitleBar, type DataColumn } from '@team6083/ui';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPackage, LuPlus, LuTriangleAlert } from 'react-icons/lu';
import { useNavigate, useSearchParams } from 'react-router';
import { PAGE_SIZE, readCursors, withCursors } from '../api/cursorPager';
import { useListParts } from '../api/partbook/generated/endpoints';
import type { Part } from '../api/partbook/generated/model';
import { isNoAccess, useCanWrite } from '../auth/useAccess';
import { NoCatalogAccess } from '../features/catalog/NoCatalogAccess';
import { ClampedText } from '../components/ClampedText';
import { CursorPager } from '../components/CursorPager';
import { ErrorAlert } from '../components/ErrorAlert';
import { ListSkeleton } from '../components/PageStates';
import { RouteAnchor, RouteButton } from '../components/RouteLinks';
import { useDraftText } from '../hooks/useDraftText';
import { paths } from '../paths';
import { AppliedFilterChips } from '../features/parts/AppliedFilterChips';
import { categoryPath } from '../features/parts/categories';
import { CategoryBreadcrumb } from '../features/parts/CategoryBreadcrumb';
import { CategoryDrawer, CategorySidebar } from '../features/parts/CategoryNav';
import { CategoryRail } from '../features/parts/CategoryRail';
import { useCategoryPin } from '../features/parts/useCategoryPin';
import { PartFilterFields, splitFilterErrors, type FilterPatch } from '../features/parts/PartFilterFields';
import { PartNumberMatches, usePartNumberMatches } from '../features/parts/PartNumberMatches';
import { PartCreateDialog } from '../features/parts/PartCreateDialog';
import { PartFlags, StatusBadge } from '../features/catalog/display';
import { missingParameterIds } from '../features/parts/missingParameters';
import { ManagedBadge } from '../features/catalog/ManagedBadge';
import {
  activeFilterCount,
  emptyFilters,
  parseFilters,
  sortOfTable,
  tableSortOf,
  toListParams,
  toSearchParams,
  withCategory,
  type PartFilters,
} from '../features/parts/partFilters';
import { useCategories, useCategoryTemplates } from '../features/catalog/reference';

/** The part search (/parts): every filter, the sort and the search text live in the URL query string. */
export function PartsPage({ creating = false, templatePart = null }: { creating?: boolean; templatePart?: Part | null }) {
  const { t } = useTranslation('parts');
  const canEdit = useCanWrite('partbook');
  const [search, setSearch] = useSearchParams();
  const filters = useMemo(() => parseFilters(search), [search]);
  const { categories } = useCategories();
  const { pinned, pin, unpin, openerRef, unpinRef } = useCategoryPin();
  const { rows: templates } = useCategoryTemplates(filters.categoryId || undefined);

  // Two boxes can commit before the page has rendered the first change: each change starts from the last one applied.
  const latest = useRef(filters);
  useLayoutEffect(() => { latest.current = filters; }, [filters]);
  const apply = useCallback(
    (next: PartFilters, replace = false) => {
      latest.current = next;
      setSearch(toSearchParams(next), { replace });
    },
    [setSearch],
  );
  const commitText = useCallback((q: string) => apply({ ...latest.current, q }, true), [apply]);
  const [text, setText] = useDraftText(filters.q, commitText);
  const set = (patch: FilterPatch) => apply({ ...latest.current, ...(typeof patch === 'function' ? patch(latest.current) : patch) });

  // The page is in the URL with the filters: one cursor per page after the first. Changing a filter or the sort
  // rewrites the URL from the filters alone, which is the first page again.
  const cursors = readCursors(search);
  const list = useListParts({ ...toListParams(filters), limit: PAGE_SIZE, cursor: cursors.at(-1) });
  const parts = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const { byTemplate, rest } = splitFilterErrors(t, list.error);
  // Choosing a category is a link, so it is a new history entry; like any filter change it starts at the first page.
  const categoryTo = (id: string) => ({ search: toSearchParams(withCategory(filters, id)).toString() });

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? null;
  // Every row is in the chosen category itself: naming it again in each row says nothing.
  const oneCategory = !!filters.categoryId && (!filters.includeSubcategories || (categories.length > 0 && !categories.some((c) => c.parentId === filters.categoryId)));
  // The parameters of the chosen category can be shown as columns, and sorted by.
  const paramColumns: DataColumn<Part>[] = filters.categoryId
    ? templates.filter(({ template }) => template.type === 'number' || template.type === 'text').slice(0, 3).map(({ template }) => ({
        key: `param.${template.id}`, header: template.name, label: template.name, numeric: template.type === 'number', priority: 'secondary' as const,
        sortValue: () => null, // the server sorts: see `pagination.count` below
        cell: (p) => {
          const v = p.effectiveParameters.find((e) => e.templateId === template.id);
          return v ? `${v.value}${v.unit ? ` ${v.unit}` : ''}` : null;
        },
      }))
    : [];
  const columns: DataColumn<Part>[] = [
    {
      key: 'name', header: t('name'), priority: 'primary', sortValue: (p) => p.name,
      cell: (p) => (
        <Stack gap="1" align="start">
          <HStack gap="2" rowGap="1" wrap="wrap">
            <RouteAnchor to={paths.part(p.id)}>{p.name}</RouteAnchor>
            {missingParameterIds(p).length > 0 && (
              <Text as="span" role="img" color="fg.warning" title={t('missingRequired', { count: missingParameterIds(p).length })} aria-label={t('missingRequired', { count: missingParameterIds(p).length })}><LuTriangleAlert /></Text>
            )}
            <StatusBadge status={p.status} /><PartFlags part={p} /><ManagedBadge record={p} />
            {p.unit !== null && <Text as="span" textStyle="xs" color="fg.muted">{t('unitValue', { unit: p.unit })}</Text>}
          </HStack>
          {p.description && <ClampedText text={p.description} lines={1} textStyle="sm" color="fg.muted" />}
        </Stack>
      ),
    },
    ...(oneCategory ? [] : [{ key: 'category', header: t('category'), cell: (p: Part) => { const n = categoryName(p.categoryId); return n ? <span title={categoryPath(categories, p.categoryId)}>{n}</span> : null; } }]),
    ...paramColumns,
    { key: 'updatedAt', header: t('updated'), priority: 'secondary', sortValue: (p) => p.updatedAt, cell: (p) => new Date(p.updatedAt).toLocaleDateString() },
  ];
  const navigate = useNavigate();
  const numberMatches = usePartNumberMatches(filters.q, filters.status);

  // The list is this page's primary data: when it is denied, the whole page is the no-access page.
  if (isNoAccess(list.error)) return <NoCatalogAccess />;

  return (
    <Stack gap="6">
      <TitleBar level={1} title={t('title')} end={canEdit && (
        <RouteButton size="sm" to={paths.newPart} aria-label={t('newPart')}><LuPlus /><Text as="span" hideBelow="md">{t('newPart')}</Text></RouteButton>
      )} />
      <Flex gap="6" align="flex-start">
        {pinned
          ? <CategorySidebar selected={filters.categoryId} to={categoryTo} unpinRef={unpinRef} onUnpin={unpin} />
          : <CategoryRail selected={filters.categoryId} to={categoryTo} openerRef={openerRef} onPin={pin} />}
        <Stack gap="4" flex="1" minW="0">
          <Stack gap="2">
            <FilterBar
              mb="0"
              search={{ value: text, onChange: setText, placeholder: t('search') }}
              activeCount={activeFilterCount(filters)}
              // The category is where the user is, not a filter: clearing keeps it, and the sort with it.
              onClear={() => apply({ ...emptyFilters, q: filters.q, categoryId: filters.categoryId, sort: filters.sort })}
            >
              <PartFilterFields filters={filters} templates={templates} errors={byTemplate} set={set} />
            </FilterBar>
            <AppliedFilterChips filters={filters} onChange={apply} />
          </Stack>
          <PartNumberMatches matches={numberMatches} />
          <HStack gap="3" wrap="wrap" hideFrom={filters.categoryId ? undefined : 'lg'}>
            <CategoryDrawer selected={filters.categoryId} to={categoryTo} />
            <CategoryBreadcrumb categories={categories} selected={filters.categoryId} to={categoryTo} />
          </HStack>
          {list.isPending && <ListSkeleton />}
          {list.error && <ErrorAlert error={list.error} issues={rest} />}
          {/* With part number matches above, an empty table is not a failed search: the matches are the answer, so no table. */}
          {list.data && !(numberMatches.length > 0 && parts.length === 0) && (
            <DataTable
              aria-label={t('title')} rows={parts} columns={columns} getRowId={(p) => p.id}
              sort={{ by: tableSortOf(filters.sort), onChange: (by) => set({ sort: sortOfTable(by, filters.sort) }) }}
              // The server sorts and pages (the pager below is the cursor pager): `count` tells the table not to sort the page itself.
              pagination={{ page: 1, pageSize: Math.max(parts.length, 1), count: parts.length, onPageChange: () => undefined }}
              onRowClick={(p, e) => (e.metaKey || e.ctrlKey ? window.open(paths.part(p.id), '_blank') : void navigate(paths.part(p.id)))}
              empty={<EmptyState icon={<LuPackage />} title={t('empty')} />}
            />
          )}
          <CursorPager
            page={cursors.length + 1} hasNext={nextCursor !== null} loading={list.isFetching}
            onPrevious={() => setSearch(withCursors(search, cursors.slice(0, -1)))}
            onNext={() => nextCursor && setSearch(withCursors(search, [...cursors, nextCursor]))}
          />
        </Stack>
      </Flex>
      {creating && (
        <PartCreateDialog templatePart={templatePart} onClose={() => void navigate(paths.parts)} onCreated={(part) => void navigate(paths.part(part.id))} />
      )}
    </Stack>
  );
}
