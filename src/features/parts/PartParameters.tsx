import { Badge, Button, Card, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, TitleBar, toaster, type DataColumn, type RowAction } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuEraser, LuListChecks, LuListPlus, LuListX, LuPencil } from 'react-icons/lu';
import { fieldIssues, fieldIssueText } from '../../api/errors';
import type { ParameterTemplate, Part } from '../../api/partbook/generated/model';
import { useCanWrite } from '../../auth/useAccess';
import { partKey, useClearPartParameter, useSetPartParameter, useUpdatePart } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { isVersionConflict, unlockConflict, useConflictLocked } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { isManaged } from '../catalog/ManagedBadge';
import { ParameterInput } from './ParameterInput';
import { paramBody, variantList, type ParamInput } from './partForm';
import { templateName, useCategoryTemplates, usePartLookup, useTemplates, useUnits } from '../catalog/reference';

interface Row {
  templateId: string;
  template: ParameterTemplate | undefined;
  value: string | null;
  unit: string | null;
  source: 'own' | 'template' | null;
  missing: boolean;
}

/**
 * One row per template the part shows: the category's templates (also those without a value), any other value, and any
 * other parameter that is missing or filled in by variants.
 */
function rowsOf(part: Part, categoryRows: ReturnType<typeof useCategoryTemplates>['rows'], byId: Map<string, ParameterTemplate>): Row[] {
  const eff = new Map(part.effectiveParameters.map((e) => [e.templateId, e]));
  const missing = new Set(part.missingParameters.map((m) => m.templateId));
  const rows: Row[] = categoryRows.map(({ template }) => {
    const e = eff.get(template.id);
    return { templateId: template.id, template, value: e?.value ?? null, unit: e?.unit ?? null, source: e?.source ?? null, missing: missing.has(template.id) };
  });
  const shown = new Set(rows.map((r) => r.templateId));
  for (const templateId of [...eff.keys(), ...missing, ...variantList(part)]) {
    if (shown.has(templateId)) continue;
    shown.add(templateId);
    const e = eff.get(templateId);
    rows.push({ templateId, template: byId.get(templateId), value: e?.value ?? null, unit: e?.unit ?? null, source: e?.source ?? null, missing: missing.has(templateId) });
  }
  return rows;
}

/**
 * The part's parameters: effective values (own or inherited from the template part); maintainers set and clear own
 * values, and on a template part say which parameters its variants fill in.
 */
export function PartParameters({ part, reload, onEditingChange }: { part: Part; reload: () => Promise<Part | undefined>; onEditingChange?: (editing: boolean) => void }) {
  const { t } = useTranslation('parts');
  const { rows: categoryRows } = useCategoryTemplates(part.categoryId);
  const { byId } = useTemplates();
  const rows = rowsOf(part, categoryRows, byId);
  const [editing, setEditingState] = useState<string | null>(null);
  const setEditing = (id: string | null) => {
    setEditingState(id);
    onEditingChange?.(id !== null);
  };
  const canWrite = useCanWrite('partbook');
  const clear = useClearPartParameter(part.id);
  const update = useUpdatePart(part.id);
  const locked = useConflictLocked(partKey(part.id));
  // A variant takes values only for what its template part lists; while that is unknown, none is offered.
  const filledHere = usePartLookup(part.variantOfId).data?.variantParameters;
  const filledByVariants = new Set(variantList(part));
  const ofCategory = new Set(categoryRows.map((r) => r.template.id));

  const reset = () => {
    clear.reset();
    update.reset();
  };
  const setList = (variantParameters: string[]) => {
    reset();
    update.mutate({ version: part.version, patch: { variantParameters } }, { onSuccess: () => toaster.success({ title: t('savedToast') }) });
  };

  const actionsOf = (r: Row): RowAction[] => {
    const inList = filledByVariants.has(r.templateId);
    const settable = part.variantOfId ? !!filledHere?.includes(r.templateId) : !inList;
    const actions: RowAction[] = [];
    if (settable) {
      actions.push({ value: 'set', icon: <LuPencil />, disabled: locked, label: r.source === 'own' ? t('common:actions.edit') : t('setValue'), onSelect: () => { reset(); setEditing(r.templateId); } });
    }
    if (r.source === 'own') {
      actions.push({
        value: 'clear', icon: <LuEraser />, danger: true, disabled: locked, label: t('clearValue'),
        onSelect: () => { reset(); clear.mutate({ version: part.version, templateId: r.templateId }, { onSuccess: () => toaster.success({ title: t('clearedToast') }) }); },
      });
    }
    // The whole list is sent: one change at a time, or the second would undo the first.
    const busy = locked || update.isPending;
    if (inList) {
      actions.push({ value: 'unlist', icon: <LuListX />, disabled: busy, label: t('stopVariantsFill'), onSelect: () => setList(variantList(part).filter((id) => id !== r.templateId)) });
    } else if (part.isTemplate && ofCategory.has(r.templateId)) {
      const own = r.source === 'own';
      actions.push({
        value: 'list', icon: <LuListPlus />, disabled: busy || own, label: own ? t('letVariantsFillNeedsClear') : t('letVariantsFill'),
        onSelect: () => {
          if (editing === r.templateId) setEditing(null);
          setList([...variantList(part), r.templateId]);
        },
      });
    }
    return actions;
  };

  const valueOf = (r: Row) => (r.value === null ? null : `${r.value}${r.unit ? ` ${r.unit}` : ''}`);

  const columns: DataColumn<Row>[] = [
    {
      key: 'name', header: t('parameter'), priority: 'primary',
      cell: (r) => (
        <HStack gap="2" wrap="wrap">
          <span>{r.template?.name ?? templateName(byId, r.templateId)}</span>
          {r.missing && <Badge colorPalette="orange" variant="subtle">{t('missing')}</Badge>}
          {/* On a phone a parameter is one line: the value ends the name's line, not a line of its own. */}
          <Text as="span" hideFrom="lg" ms="auto" textAlign="end" fontWeight="normal">{valueOf(r)}</Text>
        </HStack>
      ),
    },
    { key: 'value', header: t('value'), priority: 'secondary', cell: valueOf },
    {
      key: 'source', header: t('source'), priority: 'secondary',
      cell: (r) => {
        if (filledByVariants.has(r.templateId)) return <Badge colorPalette="blue">{t('filledByVariants')}</Badge>;
        return r.source === 'template' ? <Badge>{t('inherited')}</Badge> : r.source === 'own' ? t('own') : null;
      },
    },
  ];

  return (
    <Stack gap="3" as="section" aria-label={t('parameters')}>
      <TitleBar level={2} title={t('parameters')} />
          <DataTable
            aria-label={t('parameters')} rows={rows} columns={columns} getRowId={(r) => r.templateId}
            // The name's cell fills its card, so that the values line up at the end.
            css={{ '& td > span': { flex: '1' } }}
            empty={<EmptyState size="sm" icon={<LuListChecks />} title={t('noParameters')} />}
            rowActions={canWrite && !isManaged(part) ? actionsOf : undefined}
          />
          {clear.error && !isVersionConflict(clear.error) && <ErrorAlert error={clear.error} />}
          {update.error && !isVersionConflict(update.error) && <ErrorAlert error={update.error} />}
          {editing && (
            <ParameterEditor
              key={editing} part={part} template={rows.find((r) => r.templateId === editing)?.template} templateId={editing}
              current={part.parameters.find((p) => p.templateId === editing)}
              inherited={part.effectiveParameters.find((p) => p.templateId === editing && p.source === 'template')}
              onDone={() => setEditing(null)} reload={reload}
            />
          )}
    </Stack>
  );
}

function ParameterEditor({ part, template, templateId, current, inherited, onDone, reload }: {
  part: Part; template: ParameterTemplate | undefined; templateId: string;
  current: { value: string; unit: string | null } | undefined; inherited: { value: string; unit: string | null } | undefined;
  onDone: () => void; reload: () => Promise<Part | undefined>;
}) {
  const { t } = useTranslation('parts');
  const { units } = useUnits();
  const set = useSetPartParameter(part.id);
  // The editor works from the part as it was when it opened; Load latest replaces it.
  const [base, setBase] = useState(part);
  const [input, setInput] = useState<ParamInput>({ value: current?.value ?? '', unit: current?.unit ?? '' });
  const { locked, loading, loadLatest } = useLoadLatest(
    partKey(part.id),
    reload,
    (latest) => {
      const own = latest.parameters.find((p) => p.templateId === templateId);
      setBase(latest);
      setInput({ value: own?.value ?? '', unit: own?.unit ?? '' });
    },
    set.reset,
  );
  if (!template) return null;
  const issue = fieldIssues(set.error)[0];

  const save = () => {
    const body = paramBody(template, input);
    if (!body) return;
    set.mutate(
      { version: base.version, templateId, ...body },
      { onSuccess: () => { toaster.success({ title: t('savedToast') }); onDone(); } },
    );
  };
  return (
    <Card.Root size="sm" role="group" aria-label={t('editParameter', { name: template.name })}>
      <Card.Body gap="3">
      <ParameterInput
        template={template} units={units} value={input} onChange={setInput}
        placeholder={inherited ? `${inherited.value}${inherited.unit ? ` ${inherited.unit}` : ''}` : undefined}
        errorText={issue ? fieldIssueText(t, issue) : undefined}
      />
      <ErrorAlert error={set.error} locked={locked} issues={[]} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
      <HStack gap="2">
        <Button size="sm" loading={set.isPending} onClick={save} disabled={locked || !input.value.trim()}>{t('common:actions.save')}</Button>
        <Button size="sm" variant="outline" onClick={() => { unlockConflict(partKey(part.id)); onDone(); }}>{t('common:actions.cancel')}</Button>
      </HStack>
      </Card.Body>
    </Card.Root>
  );
}
