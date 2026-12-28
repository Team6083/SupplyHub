import { Badge, Box, Button, Dialog, Flex, IconButton, Menu, Portal, SimpleGrid, Stack, Text, VisuallyHidden } from '@chakra-ui/react';
import { EmptyState, TitleBar, toaster, useUiMessages, type RowAction } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuEllipsis, LuEraser, LuListChecks, LuListPlus, LuListX, LuPencil } from 'react-icons/lu';
import { fieldIssues, fieldIssueText } from '../../api/errors';
import type { ParameterTemplate, Part } from '../../api/partbook/generated/model';
import { useCanWrite } from '../../auth/useAccess';
import { partKey, useClearPartParameter, useSetPartParameter, useUpdatePart } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { isVersionConflict, unlockConflict, useConflictLocked } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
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
        onSelect: () => setList([...variantList(part), r.templateId]),
      });
    }
    return actions;
  };

  const actionable = canWrite && !isManaged(part);
  const items = rows.map((row) => ({ row, actions: actionable ? actionsOf(row) : [] }));
  // Once one parameter has a menu every item keeps its slot, so that the values line up.
  const menuSlot = items.some((i) => i.actions.length > 0);

  return (
    <Stack gap="3" as="section" aria-label={t('parameters')}>
      <TitleBar level={2} title={t('parameters')} />
      {items.length === 0 ? (
        <EmptyState size="sm" icon={<LuListChecks />} title={t('noParameters')} />
      ) : (
        // The role stays with the list styling gone.
        <SimpleGrid as="ul" role="list" aria-label={t('parameters')} columns={{ base: 1, md: 2, lg: 3 }} columnGap="6" listStyleType="none">
          {items.map(({ row, actions }) => (
            <ParameterItem
              key={row.templateId} row={row} name={row.template?.name ?? templateName(byId, row.templateId)}
              filledByVariants={filledByVariants.has(row.templateId)} actions={actions} menuSlot={menuSlot}
            />
          ))}
        </SimpleGrid>
      )}
      {clear.error && !isVersionConflict(clear.error) && <ErrorAlert error={clear.error} />}
      {update.error && !isVersionConflict(update.error) && <ErrorAlert error={update.error} />}
      {editing && (
        <ParameterDialog
          key={editing} part={part} template={rows.find((r) => r.templateId === editing)?.template} templateId={editing}
          current={part.parameters.find((p) => p.templateId === editing)}
          inherited={part.effectiveParameters.find((p) => p.templateId === editing && p.source === 'template')}
          onDone={() => setEditing(null)} reload={reload}
        />
      )}
    </Stack>
  );
}

/** One parameter on one line: its name, what marks it, the value (an own value has no source mark) and its actions. */
function ParameterItem({ row, name, filledByVariants, actions, menuSlot }: {
  row: Row; name: string; filledByVariants: boolean; actions: RowAction[]; menuSlot: boolean;
}) {
  const { t } = useTranslation('parts');
  const { noValue } = useUiMessages().data;
  const marked = row.missing || filledByVariants || row.source === 'template';
  return (
    <Flex as="li" align="flex-start" gap="2" py="1" minW="0" borderBottomWidth="1px" textStyle="sm">
      {/* As high as the menu button, with or without one. */}
      <Flex flex="1" minW="0" wrap="wrap" align="center" columnGap="2" py="1.5" overflowWrap="anywhere">
        <Text as="span" minW="0" color="fg.muted">{name}</Text>
        {row.missing && <Badge colorPalette="orange" variant="subtle">{t('missing')}</Badge>}
        {filledByVariants ? <Badge colorPalette="blue">{t('filledByVariants')}</Badge> : row.source === 'template' && <Badge>{t('inherited')}</Badge>}
        <Text as="span" minW="0" ms="auto" textAlign="end">
          {row.value !== null ? `${row.value}${row.unit ? ` ${row.unit}` : ''}` : !marked && (
            // A screen reader says "no value" rather than reading out the dash.
            <Text as="span" color="fg.muted"><span aria-hidden="true">—</span><VisuallyHidden>{noValue}</VisuallyHidden></Text>
          )}
        </Text>
      </Flex>
      {menuSlot && (
        <Box w="8" flexShrink="0">
          {actions.length > 0 && (
            <Menu.Root positioning={{ placement: 'bottom-end' }}>
              <Menu.Trigger asChild>
                <IconButton size="xs" variant="ghost" aria-label={t('common:actions.more')}><LuEllipsis /></IconButton>
              </Menu.Trigger>
              <Portal>
                <Menu.Positioner>
                  <Menu.Content>
                    {actions.map((a) => (
                      <Menu.Item
                        key={a.value} value={a.value} disabled={a.disabled} onSelect={a.onSelect} color={a.danger ? 'fg.error' : undefined}
                        _highlighted={a.danger ? { bg: 'bg.error', color: 'fg.error' } : undefined}
                      >
                        {a.icon}{a.label}
                      </Menu.Item>
                    ))}
                  </Menu.Content>
                </Menu.Positioner>
              </Portal>
            </Menu.Root>
          )}
        </Box>
      )}
    </Flex>
  );
}

/** The dialog that sets one parameter's own value. */
function ParameterDialog({ part, template, templateId, current, inherited, onDone, reload }: {
  part: Part; template: ParameterTemplate | undefined; templateId: string;
  current: { value: string; unit: string | null } | undefined; inherited: { value: string; unit: string | null } | undefined;
  onDone: () => void; reload: () => Promise<Part | undefined>;
}) {
  const { t } = useTranslation('parts');
  const { units } = useUnits();
  const set = useSetPartParameter(part.id);
  // The dialog works from the part as it was when it opened; Load latest replaces it.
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
  const blocked = locked || !input.value.trim();

  const save = () => {
    const body = paramBody(template, input);
    if (!body) return;
    set.mutate(
      { version: base.version, templateId, ...body },
      { onSuccess: () => { toaster.success({ title: t('savedToast') }); onDone(); } },
    );
  };
  return (
    <AppDialog open onClose={() => { unlockConflict(partKey(part.id)); onDone(); }} title={t('editParameter', { name: template.name })} size="sm">
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (!blocked && !set.isPending) save(); }}>
        <Dialog.Body>
          <Stack gap="3">
            <ParameterInput
              template={template} units={units} value={input} onChange={setInput}
              placeholder={inherited ? `${inherited.value}${inherited.unit ? ` ${inherited.unit}` : ''}` : undefined}
              errorText={issue ? fieldIssueText(t, issue) : undefined}
            />
            <ErrorAlert error={set.error} locked={locked} issues={[]} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
          </Stack>
        </Dialog.Body>
        <DialogFooter>
          <Button size="sm" type="submit" loading={set.isPending} disabled={blocked}>{t('common:actions.save')}</Button>
        </DialogFooter>
      </form>
    </AppDialog>
  );
}
