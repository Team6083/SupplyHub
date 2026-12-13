import { Badge, Button, Checkbox, HStack, Input, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FilterBar, TitleBar, type DataColumn } from '@team6083/ui';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPackage, LuPlus } from 'react-icons/lu';
import { useSearchParams } from 'react-router';
import type { TFunction } from 'i18next';
import { fieldIssues, fieldIssueText, type FieldIssue } from '../../api/errors';
import { cursorPages } from '../../api/cursorPages';
import { useListPartsInfinite } from '../../api/partbook/generated/endpoints';
import type { ParameterTemplate, Part } from '../../api/partbook/generated/model';
import { usePartbookAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { FilterSelect } from '../../components/FilterSelect';
import { ListSkeleton } from '../../components/PageStates';
import { RouteAnchor, RouteButton } from '../../components/RouteLinks';
import { FormField } from '../../components/ui/field';
import { SelectField } from '../../components/ui/select';
import { useDraftText } from '../../hooks/useDraftText';
import { paths } from '../../paths';
import { categoryOptions, categoryPath } from './categories';
import { PartFlags, StatusBadge } from './display';
import {
  activeFilterCount,
  DEFAULT_SORT,
  emptyFilters,
  parseFilters,
  toListParams,
  toSearchParams,
  withCategory,
  type ParamFilter,
  type PartFilters,
  type Tri,
} from './partFilters';
import { TRACKING_MODES } from './partForm';
import { useCategories, useCategoryTemplates } from './reference';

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
        {error && <Text role="alert" color="fg.error" fontSize="sm">{error}</Text>}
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
        {error && <Text role="alert" color="fg.error" fontSize="sm">{error}</Text>}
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
      <Input size="sm" minW="28" value={draft} placeholder={placeholder} aria-invalid={invalid || undefined} onChange={(e) => setDraft(e.currentTarget.value)} />
    </FormField>
  );
}

/** The part search (/parts): every filter, the sort and the search text live in the URL query string. */
export function PartsPage() {
  const { t } = useTranslation('parts');
  const access = usePartbookAccess();
  const canEdit = access.status === 'granted' && access.canWrite;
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

  // Changing a filter or the sort starts the list over: the filters are the query key, so a new key is a new first page.
  const list = useListPartsInfinite(toListParams(filters), { query: cursorPages });
  const parts = list.data?.pages.flatMap((p) => p.items) ?? [];
  const { byTemplate, rest } = splitFilterErrors(t, list.error);

  const sortOptions = [
    { value: DEFAULT_SORT, label: t('sort.name') },
    { value: '-updatedAt', label: t('sort.updated') },
    ...templates.map(({ template }) => ({ value: `param.${template.id}`, label: t('sort.parameter', { name: template.name }) })),
  ];
  // A parameter sort of a template that is not in the list (yet): keep it selectable so the select shows what is applied.
  if (!sortOptions.some((o) => o.value === filters.sort)) sortOptions.push({ value: filters.sort, label: t('sort.parameter', { name: filters.sort.replace('param.', '') }) });

  const columns: DataColumn<Part>[] = [
    { key: 'name', header: t('name'), priority: 'primary', cell: (p) => <RouteAnchor to={paths.part(p.id)}>{p.name}</RouteAnchor> },
    { key: 'category', header: t('category'), priority: 'secondary', cell: (p) => categoryPath(categories, p.categoryId) || null },
    { key: 'unit', header: t('unit'), cell: (p) => p.unit ?? t('pieces') },
    { key: 'flags', header: t('flagsHeader'), cell: (p) => (p.isTemplate || p.variantOfId || p.isVirtual || p.isPurchaseable || p.isAssembly ? <PartFlags part={p} /> : null) },
    {
      key: 'status', header: t('statusLabel'),
      cell: (p) => (
        <HStack gap="1" wrap="wrap">
          <StatusBadge status={p.status} />
          {p.missingParameters.length > 0 && <Badge colorPalette="orange" variant="subtle">{t('missingRequired', { count: p.missingParameters.length })}</Badge>}
        </HStack>
      ),
    },
  ];

  return (
    <Stack gap="4">
      <TitleBar level={1} title={t('title')} end={canEdit && (
        <RouteButton size="sm" to={paths.newPart} aria-label={t('newPart')}><LuPlus /><Text as="span" hideBelow="md">{t('newPart')}</Text></RouteButton>
      )} />
      <FilterBar
        mb="0"
        search={{ value: text, onChange: setText, placeholder: t('search') }}
        activeCount={activeFilterCount(filters)}
        onClear={() => apply({ ...emptyFilters, q: filters.q, sort: filters.sort.startsWith('param.') ? DEFAULT_SORT : filters.sort })}
      >
        <Stack gap="3" minW={{ md: '96' }}>
          <FilterSelect
            label={t('category')} value={filters.categoryId} onChange={(v) => apply(withCategory(filters, v))} allLabel={t('filters.allCategories')}
            options={categoryOptions(categories)}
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
      <HStack justify="end">
        <SelectField
          aria-label={t('sort.label')} size="sm" w="56" value={filters.sort} onChange={(v) => set({ sort: v || DEFAULT_SORT })} options={sortOptions}
        />
      </HStack>
      {list.isPending && <ListSkeleton />}
      {list.error && <ErrorAlert error={list.error} issues={rest} />}
      {list.data && (
        <DataTable
          aria-label={t('title')} rows={parts} columns={columns} getRowId={(p) => p.id}
          empty={<EmptyState icon={<LuPackage />} title={t('empty')} />}
        />
      )}
      {list.hasNextPage && (
        <HStack>
          <Button size="sm" variant="outline" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('common:actions.loadMore')}</Button>
        </HStack>
      )}
    </Stack>
  );
}
