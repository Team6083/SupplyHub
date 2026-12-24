import { Checkbox, HStack, Input, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FilterBar, TitleBar, type DataColumn } from '@team6083/ui';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPackage, LuPlus, LuTriangleAlert } from 'react-icons/lu';
import { useNavigate, useSearchParams } from 'react-router';
import type { TFunction } from 'i18next';
import { fieldIssues, fieldIssueText, type FieldIssue } from '../api/errors';
import { PAGE_SIZE, readCursors, withCursors } from '../api/cursorPager';
import { useListParts } from '../api/partbook/generated/endpoints';
import type { ParameterTemplate, Part } from '../api/partbook/generated/model';
import { isNoAccess, useCanWrite } from '../auth/useAccess';
import { NoCatalogAccess } from '../features/catalog/NoCatalogAccess';
import { ClampedText } from '../components/ClampedText';
import { CursorPager } from '../components/CursorPager';
import { ErrorAlert } from '../components/ErrorAlert';
import { FilterSelect } from '../components/FilterSelect';
import { ListSkeleton } from '../components/PageStates';
import { RouteAnchor, RouteButton } from '../components/RouteLinks';
import { FormField } from '../components/ui/field';
import { useDraftText } from '../hooks/useDraftText';
import { paths } from '../paths';
import { categoryPath } from '../features/parts/categories';
import { CategoryPicker } from '../features/parts/CategoryPicker';
import { PartNumberMatches, usePartNumberMatches } from '../features/parts/PartNumberMatches';
import { PartCreateDialog } from '../features/parts/PartCreateDialog';
import { PartFlags, StatusBadge } from '../features/catalog/display';
import { missingParameterIds } from '../features/parts/missingParameters';
import { ManagedBadge } from '../features/catalog/ManagedBadge';
import {
  activeFilterCount,
  DEFAULT_SORT,
  emptyFilters,
  parseFilters,
  sortOfTable,
  tableSortOf,
  toListParams,
  toSearchParams,
  withCategory,
  type ParamFilter,
  type PartFilters,
  type Tri,
} from '../features/parts/partFilters';
import { TRACKING_MODES } from '../features/parts/partForm';
import { useCategories, useCategoryTemplates } from '../features/catalog/reference';

/** A filter that is on, off or not used. */
function TriSelect({ label, value, onChange }: { label: string; value: Tri; onChange: (v: Tri) => void }) {
  const { t } = useTranslation('parts');
  return (
    <FilterSelect
      label={label} value={value} onChange={(v) => onChange(v as Tri)} allLabel={t('filters.any')}
      options={[{ value: 'true', label: t('filters.yes') }, { value: 'false', label: t('filters.no') }]}
    />
  );
}

/** The part a field error of GET /parts is about: `param.{templateId}` (also `.min` and `.max`). */
const PARAM_FIELD = /^param\.([0-9a-f]{24})/;

/** Splits the 400 field errors of the search into messages next to their parameter filter and the rest. */
export function splitFilterErrors(t: TFunction, error: unknown): { byTemplate: Record<string, string>; rest: FieldIssue[] } {
  const byTemplate: Record<string, string> = {};
  const rest: FieldIssue[] = [];
  for (const issue of fieldIssues(error)) {
    const id = PARAM_FIELD.exec(issue.field)?.[1];
    if (id) byTemplate[id] ??= fieldIssueText(t, issue);
    else rest.push(issue);
  }
  return { byTemplate, rest };
}

function ParameterFilterField({ template, filter, onChange, error }: { template: ParameterTemplate; filter: ParamFilter; onChange: (f: ParamFilter) => void; error?: string }) {
  const { t } = useTranslation('parts');
  const set = (patch: Partial<ParamFilter>) => onChange({ ...filter, ...patch });
  if (template.type === 'number') {
    const unit = template.unit ? ` (${template.unit})` : '';
    return (
      <Stack gap="1">
        <HStack align="start" gap="2" wrap="wrap">
          <DraftField label={`${template.name}${unit}`} value={filter.eq ?? ''} onCommit={(v) => set({ eq: v })} placeholder={t('filters.numberExample')} invalid={!!error} />
          <DraftField label={t('filters.min', { name: template.name })} value={filter.min ?? ''} onCommit={(v) => set({ min: v })} invalid={!!error} />
          <DraftField label={t('filters.max', { name: template.name })} value={filter.max ?? ''} onCommit={(v) => set({ max: v })} invalid={!!error} />
        </HStack>
        {error && <Text role="alert" color="fg.error" textStyle="sm">{error}</Text>}
      </Stack>
    );
  }
  if (template.type === 'choice' || template.type === 'boolean') {
    const options = template.type === 'choice'
      ? template.choices.map((c) => ({ value: c, label: c }))
      : [{ value: 'true', label: t('boolean.true') }, { value: 'false', label: t('boolean.false') }];
    return (
      <Stack gap="1">
        <FilterSelect label={template.name} value={filter.eq ?? ''} onChange={(v) => set({ eq: v })} options={options} allLabel={t('filters.any')} />
        {error && <Text role="alert" color="fg.error" textStyle="sm">{error}</Text>}
      </Stack>
    );
  }
  return (
    <DraftField label={template.name} value={filter.eq ?? ''} onCommit={(v) => set({ eq: v })} errorText={error} />
  );
}

/** A text filter that updates the URL once typing has paused. */
function DraftField({ label, value, onCommit, placeholder, invalid, errorText }: { label: string; value: string; onCommit: (v: string) => void; placeholder?: string; invalid?: boolean; errorText?: string }) {
  const [draft, setDraft] = useDraftText(value, onCommit);
  return (
    <FormField label={label} errorText={errorText} flex="1">
      <Input value={draft} placeholder={placeholder} aria-invalid={invalid || undefined} onChange={(e) => setDraft(e.currentTarget.value)} />
    </FormField>
  );
}

/** The part search (/parts): every filter, the sort and the search text live in the URL query string. */
export function PartsPage({ creating = false, templatePart = null }: { creating?: boolean; templatePart?: Part | null }) {
  const { t } = useTranslation('parts');
  const canEdit = useCanWrite('partbook');
  const [search, setSearch] = useSearchParams();
  const filters = useMemo(() => parseFilters(search), [search]);
  const { categories } = useCategories();
  const { rows: templates } = useCategoryTemplates(filters.categoryId || undefined);

  const apply = useCallback(
    (next: PartFilters, replace = false) => setSearch(toSearchParams(next), { replace }),
    [setSearch],
  );
  const commitText = useCallback((q: string) => apply({ ...parseFilters(search), q }, true), [apply, search]);
  const [text, setText] = useDraftText(filters.q, commitText);
  const set = (patch: Partial<PartFilters>) => apply({ ...filters, ...patch });

  // The page is in the URL with the filters: one cursor per page after the first. Changing a filter or the sort
  // rewrites the URL from the filters alone, which is the first page again.
  const cursors = readCursors(search);
  const list = useListParts({ ...toListParams(filters), limit: PAGE_SIZE, cursor: cursors.at(-1) });
  const parts = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const { byTemplate, rest } = splitFilterErrors(t, list.error);

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? null;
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
          <HStack gap="2">
            <RouteAnchor to={paths.part(p.id)}>{p.name}</RouteAnchor>
            {missingParameterIds(p).length > 0 && (
              <Text as="span" role="img" color="fg.warning" title={t('missingRequired', { count: missingParameterIds(p).length })} aria-label={t('missingRequired', { count: missingParameterIds(p).length })}><LuTriangleAlert /></Text>
            )}
          </HStack>
          {p.description && <ClampedText text={p.description} lines={2} textStyle="sm" color="fg.muted" />}
          <HStack gap="1" wrap="wrap"><StatusBadge status={p.status} /><PartFlags part={p} /><ManagedBadge record={p} /></HStack>
        </Stack>
      ),
    },
    { key: 'category', header: t('category'), priority: 'secondary', cell: (p) => { const n = categoryName(p.categoryId); return n ? <span title={categoryPath(categories, p.categoryId)}>{n}</span> : null; } },
    { key: 'unit', header: t('unit'), cell: (p) => p.unit ?? t('pieces') },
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
      <FilterBar
        search={{ value: text, onChange: setText, placeholder: t('search') }}
        activeCount={activeFilterCount(filters)}
        onClear={() => apply({ ...emptyFilters, q: filters.q, sort: filters.sort.startsWith('param.') ? DEFAULT_SORT : filters.sort })}
      >
        <Stack gap="3">
          <CategoryPicker
            label={t('category')} categories={categories} value={filters.categoryId} onChange={(v) => apply(withCategory(filters, v))}
            placeholder={t('filters.allCategories')} clearable
          />
          {filters.categoryId && (
            <Checkbox.Root size="sm" checked={filters.includeSubcategories} onCheckedChange={(e) => set({ includeSubcategories: e.checked === true })}>
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label>{t('filters.includeSubcategories')}</Checkbox.Label>
            </Checkbox.Root>
          )}
          <FilterSelect
            label={t('statusLabel')} value={filters.status === 'active' ? '' : filters.status} allLabel={t('statusOptions.active')}
            onChange={(v) => set({ status: v === 'inactive' || v === 'all' ? v : 'active' })}
            options={[{ value: 'inactive', label: t('statusOptions.inactive') }, { value: 'all', label: t('statusOptions.all') }]}
          />
          <TriSelect label={t('flagLabels.isTemplate')} value={filters.isTemplate} onChange={(v) => set({ isTemplate: v })} />
          <TriSelect label={t('flagLabels.isVirtual')} value={filters.isVirtual} onChange={(v) => set({ isVirtual: v })} />
          <TriSelect label={t('flagLabels.isPurchaseable')} value={filters.isPurchaseable} onChange={(v) => set({ isPurchaseable: v })} />
          <FilterSelect
            label={t('trackingMode')} value={filters.trackingMode} onChange={(v) => set({ trackingMode: v as PartFilters['trackingMode'] })} allLabel={t('filters.any')}
            options={TRACKING_MODES.map((m) => ({ value: m, label: t(`tracking.${m}`) }))}
          />
          <TriSelect label={t('filters.missingParameters')} value={filters.missingParameters} onChange={(v) => set({ missingParameters: v })} />
          {templates.length > 0 && (
            <Stack gap="3" role="group" aria-label={t('filters.parameters')}>
              <Text textStyle="sm" fontWeight="medium">{t('filters.parameters')}</Text>
              {templates.map(({ template }) => (
                <ParameterFilterField
                  key={template.id} template={template} filter={filters.params[template.id] ?? {}} error={byTemplate[template.id]}
                  onChange={(f) => set({ params: { ...filters.params, [template.id]: f } })}
                />
              ))}
            </Stack>
          )}
        </Stack>
      </FilterBar>
      <PartNumberMatches matches={numberMatches} />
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
      {creating && (
        <PartCreateDialog templatePart={templatePart} onClose={() => void navigate(paths.parts)} onCreated={(part) => void navigate(paths.part(part.id))} />
      )}
      <CursorPager
        page={cursors.length + 1} hasNext={nextCursor !== null} loading={list.isFetching}
        onPrevious={() => setSearch(withCursors(search, cursors.slice(0, -1)))}
        onNext={() => nextCursor && setSearch(withCursors(search, [...cursors, nextCursor]))}
      />
    </Stack>
  );
}
