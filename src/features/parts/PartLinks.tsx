import { Button, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, TitleBar, toaster, type DataColumn, type RowAction } from '@team6083/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFactory, LuFilePen, LuPencil, LuPlus, LuPower, LuPowerOff, LuStore } from 'react-icons/lu';
import { useListPartManufacturerParts, useListPartSupplierParts } from '../../api/partbook/generated/endpoints';
import type { ManufacturerPart, Part, SupplierPart } from '../../api/partbook/generated/model';
import { manufacturerPartKey, supplierPartKey, useManufacturerPartWrite, useSupplierPartWrite } from '../../api/partbook/mutations';
import { ALL_STATUSES } from '../../api/partbook/cache';
import { latestOf } from '../../api/useLoadLatest';
import { unlockConflict, useConflictLockedKeys } from '../../api/versioned';
import { useCanWrite } from '../../auth/useAccess';
import { ShowInactiveSwitch } from '../catalog/ShowInactiveSwitch';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ListSkeleton } from '../../components/PageStates';
import { CompanyLink, CopyableCode, DescriptionTip, SiteLink, SkuWithBarcode, StatusBadge } from '../catalog/display';
import { isManaged, ManagedBadge } from '../catalog/ManagedBadge';
import { useCompanyLookup } from '../catalog/reference';
import { lazyForm, SuggestDialog } from '../catalog/SuggestDialog';
import { useSuggestTargets, type SuggestTarget } from '../catalog/suggestTarget';
import { ManufacturerPartDialog, SupplierPartDialog } from './PartLinkDialogs';
import { supplierPartPrefill } from './partLinkForms';

const SuggestLinkForm = lazyForm(() => import('./SuggestLinkForm'));

/** The supplier part dialog prefilled from a manufacturer part; it opens once the part's company is known (is it a supplier?). */
function SupplierFromManufacturerDialog({ part, from, onClose }: { part: Part; from: ManufacturerPart; onClose: () => void }) {
  const company = useCompanyLookup(from.companyId);
  if (company.isPending) return null;
  return <SupplierPartDialog open onClose={onClose} part={part} row={null} prefill={supplierPartPrefill(from, company.data?.isSupplier === true)} />;
}

/**
 * Template parts usually have no manufacturer or supplier parts (their variants do), so there a list without any record
 * (inactive ones count) takes no section: `bare` is the add button alone, `hidden` nothing at all (still loading, or
 * nothing to add).
 */
function sectionState(part: Part, list: { isPending: boolean; error: unknown; data?: { items: unknown[] } }, canWrite: boolean): 'full' | 'bare' | 'hidden' {
  if (!part.isTemplate || list.error) return 'full';
  if (list.isPending) return 'hidden';
  if (list.data?.items.length) return 'full';
  return canWrite ? 'bare' : 'hidden';
}

/**
 * The frame of the two sections. Bare or full it is the same element with the children in the same place, so that an
 * open dialog stays as it is when the first record arrives.
 */
function LinkSection({ bare, title, addLabel, canWrite, onAdd, showInactive, onShowInactive, children }: {
  bare: boolean; title: string; addLabel: string; canWrite: boolean; onAdd: () => void;
  showInactive: boolean; onShowInactive: (checked: boolean) => void; children: ReactNode;
}) {
  return (
    // Without a name a section is no region. A full one takes the whole line of the page's wrapping row.
    <Stack gap="3" as="section" aria-label={bare ? undefined : title} w={bare ? undefined : 'full'} minW="0">
      {bare ? canWrite && (
        <Button size="sm" variant="outline" alignSelf="start" onClick={onAdd}><LuPlus />{addLabel}</Button>
      ) : (
        <TitleBar
          level={2} title={title}
          after={<ShowInactiveSwitch checked={showInactive} onChange={onShowInactive} />}
          end={canWrite && (
            <Button size="sm" variant="outline" aria-label={addLabel} onClick={onAdd}><LuPlus /><Text as="span" hideBelow="md">{addLabel}</Text></Button>
          )}
        />
      )}
      {children}
    </Stack>
  );
}

/**
 * The manufacturer parts of a part. The API lists them unpaged; all of them are fetched (active and inactive) and the
 * inactive ones are shown on request, so activating one does not make a row vanish.
 */
export function ManufacturerPartsSection({ part }: { part: Part }) {
  const { t } = useTranslation('parts');
  const list = useListPartManufacturerParts(part.id, ALL_STATUSES);
  const canWrite = useCanWrite('partbook');
  const write = useManufacturerPartWrite();
  const lockedKeys = useConflictLockedKeys();
  const [showInactive, setShowInactive] = useState(false);
  const [dialog, setDialog] = useState<{ id: string | null } | null>(null);
  const [supplierFrom, setSupplierFrom] = useState<ManufacturerPart | null>(null);
  const [suggesting, setSuggesting] = useState<{ row: ManufacturerPart; target: SuggestTarget } | null>(null);
  const all = list.data?.items ?? [];
  const suggestTarget = useSuggestTargets(all.map((m) => m.managedBy));
  const rows = showInactive ? all : all.filter((m) => m.status === 'active');
  const editing = dialog?.id ? (all.find((m) => m.id === dialog.id) ?? null) : null;

  const columns: DataColumn<ManufacturerPart>[] = [
    { key: 'company', header: t('manufacturer'), priority: 'primary', cell: (m) => <HStack gap="2" wrap="wrap"><CompanyLink id={m.companyId} /><StatusBadge status={m.status} /><ManagedBadge record={m} link /><DescriptionTip text={m.description} record={m.mpn} /></HStack> },
    { key: 'mpn', header: t('mpn'), cell: (m) => (m.mpn ? <CopyableCode value={m.mpn} /> : null) },
    { key: 'url', header: t('url'), cell: (m) => (m.url ? <SiteLink url={m.url} label={t('openUrl')} /> : null) },
  ];
  // A managed row is changed at its source; adding a supplier part for it creates a record of ours.
  const actions = (m: ManufacturerPart): RowAction[] => {
    const own = !isManaged(m);
    const locked = lockedKeys.has(manufacturerPartKey(m.id));
    const target = suggestTarget(m.managedBy);
    return [
      ...(target ? [{ value: 'suggest', icon: <LuFilePen />, label: t('suggest.button'), onSelect: () => setSuggesting({ row: m, target }) }] : []),
      ...(own ? [{ value: 'edit', icon: <LuPencil />, label: t('common:actions.edit'), disabled: locked, onSelect: () => { write.reset(); setDialog({ id: m.id }); } }] : []),
      ...(m.status === 'active' ? [{ value: 'addSupplierPart', icon: <LuStore />, label: t('addSupplierPartFrom'), onSelect: () => setSupplierFrom(m) }] : []),
      ...(!own ? [] : [m.status === 'active'
        ? { value: 'deactivate', icon: <LuPowerOff />, disabled: locked, label: t('common:actions.deactivate'), onSelect: () => write.mutate({ row: m, action: 'deactivate' }, { onSuccess: () => toaster.success({ title: t('deactivatedToast') }) }) }
        : { value: 'activate', icon: <LuPower />, disabled: locked, label: t('common:actions.activate'), onSelect: () => write.mutate({ row: m, action: 'activate' }, { onSuccess: () => toaster.success({ title: t('activatedToast') }) }) }]),
    ];
  };

  const state = sectionState(part, list, canWrite);
  if (state === 'hidden' && !dialog) return null;

  return (
    <LinkSection
      bare={state !== 'full'} title={t('manufacturerParts')} addLabel={t('addManufacturerPart')} canWrite={canWrite}
      onAdd={() => { write.reset(); setDialog({ id: null }); }} showInactive={showInactive} onShowInactive={setShowInactive}
    >
      {list.isPending && state === 'full' && <ListSkeleton rows={2} />}
      {list.error && <ErrorAlert error={list.error} />}
      {!dialog && <ErrorAlert error={write.error} locked={all.some((m) => lockedKeys.has(manufacturerPartKey(m.id)))} onLoadLatest={() => void list.refetch().then((res) => { if (res.error) return; for (const m of all) unlockConflict(manufacturerPartKey(m.id)); write.reset(); })} />}
      {list.data && state === 'full' && (
        <DataTable aria-label={t('manufacturerParts')} rows={rows} columns={columns} getRowId={(m) => m.id} rowActions={canWrite ? actions : undefined}
          empty={<EmptyState size="sm" icon={<LuFactory />} title={t('noManufacturerParts')} />} />
      )}
      {dialog && (dialog.id === null || editing) && (
        <ManufacturerPartDialog
          open onClose={() => setDialog(null)} part={part} row={editing}
          reloadRow={async (id) => (await latestOf(list.refetch()))?.items.find((m) => m.id === id)}
        />
      )}
      {supplierFrom && <SupplierFromManufacturerDialog part={part} from={supplierFrom} onClose={() => setSupplierFrom(null)} />}
      {suggesting && (
        <SuggestDialog open onClose={() => setSuggesting(null)}>
          <SuggestLinkForm part={part} list="manufacturerParts" {...suggesting} />
        </SuggestDialog>
      )}
    </LinkSection>
  );
}

/** The supplier parts of a part (unpaged, like the manufacturer parts). */
export function SupplierPartsSection({ part }: { part: Part }) {
  const { t } = useTranslation('parts');
  const list = useListPartSupplierParts(part.id, ALL_STATUSES);
  const mparts = useListPartManufacturerParts(part.id, ALL_STATUSES);
  const canWrite = useCanWrite('partbook');
  const write = useSupplierPartWrite();
  const lockedKeys = useConflictLockedKeys();
  const [showInactive, setShowInactive] = useState(false);
  const [dialog, setDialog] = useState<{ id: string | null } | null>(null);
  const all = list.data?.items ?? [];
  const rows = showInactive ? all : all.filter((s) => s.status === 'active');
  const editing = dialog?.id ? (all.find((s) => s.id === dialog.id) ?? null) : null;
  const [suggesting, setSuggesting] = useState<{ row: SupplierPart; target: SuggestTarget } | null>(null);
  const suggestTarget = useSuggestTargets(all.map((s) => s.managedBy));
  // Only a part number that was found can be copied: the id shown without one is of no use in a shop.
  const mpn = (id: string | null) => {
    if (!id) return null;
    const found = mparts.data?.items.find((m) => m.id === id)?.mpn;
    return found ? <CopyableCode value={found} /> : id;
  };

  const columns: DataColumn<SupplierPart>[] = [
    { key: 'company', header: t('supplier'), priority: 'primary', cell: (s) => <HStack gap="2" wrap="wrap"><CompanyLink id={s.companyId} /><StatusBadge status={s.status} /><ManagedBadge record={s} link /><DescriptionTip text={s.description} record={s.sku || s.url || s.id} /></HStack> },
    { key: 'sku', header: t('sku'), cell: (s) => (s.gtin ? <SkuWithBarcode sku={s.sku} gtin={s.gtin} /> : s.sku ? <CopyableCode value={s.sku} /> : null) },
    { key: 'pack', header: t('pack'), cell: (s) => `${s.packQuantity} ${s.packUnit ?? part.unit ?? t('pieces')}` },
    { key: 'mpn', header: t('manufacturerPart'), priority: 'secondary', cell: (s) => mpn(s.manufacturerPartId) },
    { key: 'url', header: t('url'), cell: (s) => (s.url ? <SiteLink url={s.url} label={t('openUrl')} /> : null) },
  ];
  const actions = (s: SupplierPart): RowAction[] => {
    const target = suggestTarget(s.managedBy);
    if (isManaged(s)) return target ? [{ value: 'suggest', icon: <LuFilePen />, label: t('suggest.button'), onSelect: () => setSuggesting({ row: s, target }) }] : [];
    return [
      { value: 'edit', icon: <LuPencil />, label: t('common:actions.edit'), disabled: lockedKeys.has(supplierPartKey(s.id)), onSelect: () => { write.reset(); setDialog({ id: s.id }); } },
      s.status === 'active'
        ? { value: 'deactivate', icon: <LuPowerOff />, disabled: lockedKeys.has(supplierPartKey(s.id)), label: t('common:actions.deactivate'), onSelect: () => write.mutate({ row: s, action: 'deactivate' }, { onSuccess: () => toaster.success({ title: t('deactivatedToast') }) }) }
        : { value: 'activate', icon: <LuPower />, disabled: lockedKeys.has(supplierPartKey(s.id)), label: t('common:actions.activate'), onSelect: () => write.mutate({ row: s, action: 'activate' }, { onSuccess: () => toaster.success({ title: t('activatedToast') }) }) },
    ];
  };

  const state = sectionState(part, list, canWrite);
  if (state === 'hidden' && !dialog) return null;

  return (
    <LinkSection
      bare={state !== 'full'} title={t('supplierParts')} addLabel={t('addSupplierPart')} canWrite={canWrite}
      onAdd={() => { write.reset(); setDialog({ id: null }); }} showInactive={showInactive} onShowInactive={setShowInactive}
    >
      {list.isPending && state === 'full' && <ListSkeleton rows={2} />}
      {list.error && <ErrorAlert error={list.error} />}
      {!dialog && <ErrorAlert error={write.error} locked={all.some((s) => lockedKeys.has(supplierPartKey(s.id)))} onLoadLatest={() => void list.refetch().then((res) => { if (res.error) return; for (const s of all) unlockConflict(supplierPartKey(s.id)); write.reset(); })} />}
      {list.data && state === 'full' && (
        <DataTable aria-label={t('supplierParts')} rows={rows} columns={columns} getRowId={(s) => s.id} rowActions={canWrite ? actions : undefined}
          empty={<EmptyState size="sm" icon={<LuStore />} title={t('noSupplierParts')} />} />
      )}
      {dialog && (dialog.id === null || editing) && (
        <SupplierPartDialog
          open onClose={() => setDialog(null)} part={part} row={editing}
          reloadRow={async (id) => (await latestOf(list.refetch()))?.items.find((s) => s.id === id)}
        />
      )}
      {suggesting && (
        <SuggestDialog open onClose={() => setSuggesting(null)}>
          <SuggestLinkForm part={part} list="supplierParts" {...suggesting} />
        </SuggestDialog>
      )}
    </LinkSection>
  );
}
