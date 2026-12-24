import { Checkbox, HStack, Input, Stack, Text } from '@chakra-ui/react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { fieldIssues, fieldIssueText, type FieldIssue } from '../../api/errors';
import type { ParameterTemplate } from '../../api/partbook/generated/model';
import { FilterSelect } from '../../components/FilterSelect';
import { FormField } from '../../components/ui/field';
import { useDraftText } from '../../hooks/useDraftText';
import type { CategoryTemplate } from '../catalog/reference';
import type { ParamFilter, PartFilters, Tri } from './partFilters';
import { TRACKING_MODES } from './partForm';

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

/** A change to the filters; as a function, from the filters it is applied to. */
export type FilterPatch = Partial<PartFilters> | ((f: PartFilters) => Partial<PartFilters>);

function ParameterFilterField({ template, filter, onChange, error }: { template: ParameterTemplate; filter: ParamFilter; onChange: (patch: ParamFilter) => void; error?: string }) {
  const { t } = useTranslation('parts');
  if (template.type === 'number') {
    const unit = template.unit ? ` (${template.unit})` : '';
    return (
      <Stack gap="1">
        <HStack align="start" gap="2" wrap="wrap">
          <DraftField label={`${template.name}${unit}`} value={filter.eq ?? ''} onCommit={(v) => onChange({ eq: v })} placeholder={t('filters.numberExample')} invalid={!!error} />
          <DraftField label={t('filters.min', { name: template.name })} value={filter.min ?? ''} onCommit={(v) => onChange({ min: v })} invalid={!!error} />
          <DraftField label={t('filters.max', { name: template.name })} value={filter.max ?? ''} onCommit={(v) => onChange({ max: v })} invalid={!!error} />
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
        <FilterSelect label={template.name} value={filter.eq ?? ''} onChange={(v) => onChange({ eq: v })} options={options} allLabel={t('filters.any')} />
        {error && <Text role="alert" color="fg.error" textStyle="sm">{error}</Text>}
      </Stack>
    );
  }
  return (
    <DraftField label={template.name} value={filter.eq ?? ''} onCommit={(v) => onChange({ eq: v })} errorText={error} />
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

/** The fields of the part search's Filter popover. The category is chosen in the sidebar, not here. */
export function PartFilterFields({ filters, templates, errors, set }: {
  filters: PartFilters;
  templates: readonly CategoryTemplate[];
  /** Field errors of the search, by template id. */
  errors: Record<string, string>;
  set: (patch: FilterPatch) => void;
}) {
  const { t } = useTranslation('parts');
  return (
    <>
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
      {!filters.variantOf && (
        // Without template parts the list is never grouped: the choice would do nothing.
        <Checkbox.Root size="sm" checked={filters.separateVariants} disabled={filters.isTemplate === 'false'} onCheckedChange={(e) => set({ separateVariants: e.checked === true })}>
          <Checkbox.HiddenInput />
          <Checkbox.Control />
          <Checkbox.Label>{t('filters.separateVariants')}</Checkbox.Label>
        </Checkbox.Root>
      )}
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
              key={template.id} template={template} filter={filters.params[template.id] ?? {}} error={errors[template.id]}
              onChange={(patch) => set((f) => ({ params: { ...f.params, [template.id]: { ...f.params[template.id], ...patch } } }))}
            />
          ))}
        </Stack>
      )}
    </>
  );
}
