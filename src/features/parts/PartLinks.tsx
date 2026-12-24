import { Button, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, TitleBar, toaster, type DataColumn, type RowAction } from '@team6083/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFactory, LuPencil, LuPlus, LuPower, LuPowerOff, LuStore } from 'react-icons/lu';
import { getGetCompanyQueryOptions, useListPartManufacturerParts, useListPartSupplierParts } from '../../api/partbook/generated/endpoints';
import type { ManufacturerPart, Part, SupplierPart } from '../../api/partbook/generated/model';
import { manufacturerPartKey, supplierPartKey, useManufacturerPartWrite, useSupplierPartWrite } from '../../api/partbook/mutations';
import { ALL_STATUSES } from '../../api/partbook/cache';
import { unlockConflict, useConflictLockedKeys } from '../../api/versioned';
import { useCanWrite } from '../../auth/useAccess';
import { ShowInactiveSwitch } from '../catalog/ShowInactiveSwitch';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ListSkeleton } from '../../components/PageStates';
import { CompanyLink, ExternalUrl, StatusBadge } from '../catalog/display';
import { isManaged, ManagedBadge } from '../catalog/ManagedBadge';
import { useCompanyLookup } from '../catalog/reference';
import { ManufacturerPartDialog, SupplierPartDialog } from './PartLinkDialogs';
import { supplierPartPrefill } from './partLinkForms';

/** The supplier part dialog prefilled from a manufacturer part; it opens once the part's company is known (is it a supplier?). */
function SupplierFromManufacturerDialog({ part, from, onClose }: { part: Part; from: ManufacturerPart; onClose: () => void }) {
  const company = useCompanyLookup(from.companyId);
  if (company.isPending) return null;
  return <SupplierPartDialog open onClose={onClose} part={part} row={null} prefill={supplierPartPrefill(from, company.data?.isSupplier === true)} />;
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
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<{ id: string | null } | null>(null);
  const [supplierFrom, setSupplierFrom] = useState<ManufacturerPart | null>(null);
  const all = list.data?.items ?? [];
  const rows = showInactive ? all : all.filter((m) => m.status === 'active');
  const editing = dialog?.id ? (all.find((m) => m.id === dialog.id) ?? null) : null;

  const columns: DataColumn<ManufacturerPart>[] = [
    { key: 'company', header: t('manufacturer'), priority: 'primary', cell: (m) => <CompanyLink id={m.companyId} /> },
    { key: 'mpn', header: t('mpn'), cell: (m) => m.mpn },
    { key: 'url', header: t('url'), priority: 'secondary', cell: (m) => (m.url ? <ExternalUrl url={m.url} label={t('openUrl')} /> : null) },
    { key: 'status', header: t('statusLabel'), cell: (m) => <HStack gap="2" wrap="wrap"><StatusBadge status={m.status} /><ManagedBadge record={m} link /></HStack> },
  ];
  // A managed row is changed at its source; adding a supplier part for it creates a record of ours.
  const actions = (m: ManufacturerPart): RowAction[] => {
    const own = !isManaged(m);
    const locked = lockedKeys.has(manufacturerPartKey(m.id));
    return [
      ...(own ? [{ value: 'edit', icon: <LuPencil />, label: t('common:actions.edit'), disabled: locked, onSelect: () => { write.reset(); setDialog({ id: m.id }); } }] : []),
      ...(m.status === 'active' ? [{ value: 'addSupplierPart', icon: <LuStore />, label: t('addSupplierPartFrom'), onSelect: () => setSupplierFrom(m) }] : []),
      ...(!own ? [] : [m.status === 'active'
        ? { value: 'deactivate', icon: <LuPowerOff />, disabled: locked, label: t('common:actions.deactivate'), onSelect: () => write.mutate({ row: m, action: 'deactivate' }, { onSuccess: () => toaster.success({ title: t('deactivatedToast') }) }) }
        : { value: 'activate', icon: <LuPower />, disabled: locked, label: t('common:actions.activate'), onSelect: () => write.mutate({ row: m, action: 'activate' }, { onSuccess: () => toaster.success({ title: t('activatedToast') }) }) }]),
    ];
  };

  return (
    <Stack gap="3" as="section" aria-label={t('manufacturerParts')}>
      <TitleBar
        level={2} title={t('manufacturerParts')}
        after={<ShowInactiveSwitch checked={showInactive} onChange={setShowInactive} />}
        end={canWrite && (
          <Button size="sm" variant="outline" aria-label={t('addManufacturerPart')} onClick={() => { write.reset(); setDialog({ id: null }); }}><LuPlus /><Text as="span" hideBelow="md">{t('addManufacturerPart')}</Text></Button>
        )}
      />
      {list.isPending && <ListSkeleton rows={2} />}
      {list.error && <ErrorAlert error={list.error} />}
      {!dialog && <ErrorAlert error={write.error} locked={all.some((m) => lockedKeys.has(manufacturerPartKey(m.id)))} onLoadLatest={() => void list.refetch().then((res) => { if (res.error) return; for (const m of all) unlockConflict(manufacturerPartKey(m.id)); write.reset(); })} />}
      {list.data && (
        <DataTable aria-label={t('manufacturerParts')} rows={rows} columns={columns} getRowId={(m) => m.id} rowActions={canWrite ? actions : undefined}
          empty={<EmptyState size="sm" icon={<LuFactory />} title={t('noManufacturerParts')} />} />
      )}
      {dialog && (dialog.id === null || editing) && (
        <ManufacturerPartDialog
          open onClose={() => setDialog(null)} part={part} row={editing}
          reloadRow={async (id) => (await list.refetch()).data?.items.find((m) => m.id === id)}
          onCreated={(created) => {
            // A manufacturer that is also a supplier: offer the supplier part for the same number, unobtrusively.
            void qc.fetchQuery({ ...getGetCompanyQueryOptions(created.companyId), staleTime: 60_000 }).then((c) => {
              if (c.isSupplier) toaster.info({ title: t('offerSupplierPart', { mpn: created.mpn }), action: { label: t('addSupplierPart'), onClick: () => setSupplierFrom(created) } });
            }).catch(() => undefined);
          }}
        />
      )}
      {supplierFrom && <SupplierFromManufacturerDialog part={part} from={supplierFrom} onClose={() => setSupplierFrom(null)} />}
    </Stack>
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
  const mpn = (id: string | null) => (id ? (mparts.data?.items.find((m) => m.id === id)?.mpn ?? id) : null);

  const columns: DataColumn<SupplierPart>[] = [
    { key: 'company', header: t('supplier'), priority: 'primary', cell: (s) => <CompanyLink id={s.companyId} /> },
    { key: 'sku', header: t('sku'), cell: (s) => s.sku },
    { key: 'pack', header: t('pack'), cell: (s) => `${s.packQuantity} ${s.packUnit ?? part.unit ?? t('pieces')}` },
    { key: 'mpn', header: t('manufacturerPart'), priority: 'secondary', cell: (s) => mpn(s.manufacturerPartId) },
    { key: 'url', header: t('url'), priority: 'secondary', cell: (s) => (s.url ? <ExternalUrl url={s.url} label={t('openUrl')} /> : null) },
    { key: 'status', header: t('statusLabel'), cell: (s) => <HStack gap="2" wrap="wrap"><StatusBadge status={s.status} /><ManagedBadge record={s} link /></HStack> },
  ];
  const actions = (s: SupplierPart): RowAction[] => isManaged(s) ? [] : [
    { value: 'edit', icon: <LuPencil />, label: t('common:actions.edit'), disabled: lockedKeys.has(supplierPartKey(s.id)), onSelect: () => { write.reset(); setDialog({ id: s.id }); } },
    s.status === 'active'
      ? { value: 'deactivate', icon: <LuPowerOff />, disabled: lockedKeys.has(supplierPartKey(s.id)), label: t('common:actions.deactivate'), onSelect: () => write.mutate({ row: s, action: 'deactivate' }, { onSuccess: () => toaster.success({ title: t('deactivatedToast') }) }) }
      : { value: 'activate', icon: <LuPower />, disabled: lockedKeys.has(supplierPartKey(s.id)), label: t('common:actions.activate'), onSelect: () => write.mutate({ row: s, action: 'activate' }, { onSuccess: () => toaster.success({ title: t('activatedToast') }) }) },
  ];

  return (
    <Stack gap="3" as="section" aria-label={t('supplierParts')}>
      <TitleBar
        level={2} title={t('supplierParts')}
        after={<ShowInactiveSwitch checked={showInactive} onChange={setShowInactive} />}
        end={canWrite && (
          <Button size="sm" variant="outline" aria-label={t('addSupplierPart')} onClick={() => { write.reset(); setDialog({ id: null }); }}><LuPlus /><Text as="span" hideBelow="md">{t('addSupplierPart')}</Text></Button>
        )}
      />
      {list.isPending && <ListSkeleton rows={2} />}
      {list.error && <ErrorAlert error={list.error} />}
      {!dialog && <ErrorAlert error={write.error} locked={all.some((s) => lockedKeys.has(supplierPartKey(s.id)))} onLoadLatest={() => void list.refetch().then((res) => { if (res.error) return; for (const s of all) unlockConflict(supplierPartKey(s.id)); write.reset(); })} />}
      {list.data && (
        <DataTable aria-label={t('supplierParts')} rows={rows} columns={columns} getRowId={(s) => s.id} rowActions={canWrite ? actions : undefined}
          empty={<EmptyState size="sm" icon={<LuStore />} title={t('noSupplierParts')} />} />
      )}
      {dialog && (dialog.id === null || editing) && (
        <SupplierPartDialog
          open onClose={() => setDialog(null)} part={part} row={editing}
          reloadRow={async (id) => (await list.refetch()).data?.items.find((s) => s.id === id)}
        />
      )}
    </Stack>
  );
}
