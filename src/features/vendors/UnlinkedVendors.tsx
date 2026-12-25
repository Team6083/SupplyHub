import { Button, Stack } from '@chakra-ui/react';
import { DataTable, TitleBar, type DataColumn } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPencil, LuPlus } from 'react-icons/lu';
import { useMeta } from '../../api/procurementHub/meta';
import type { Vendor } from '../../api/procurementHub/types';
import { usePartbookNameConflicts, useVendors } from '../../api/procurementHub/vendors';
import { useCanWrite } from '../../auth/useAccess';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { ErrorAlert } from '../../components/ErrorAlert';
import { StatusBadge } from '../../components/StatusBadge';
import { SiteLink } from '../catalog/display';
import { AddCompanyDialog } from './AddCompanyDialog';
import { NameConflictsNotice } from './NameConflictsNotice';
import { VendorModal } from './VendorModal';

function Content() {
  const { t } = useTranslation(['admin', 'companies']);
  const partbookEnabled = useMeta().data?.partbookEnabled ?? false;
  const vendors = useVendors(true);
  // The row the dialog was opened with: its version is the one sent.
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [adding, setAdding] = useState<Vendor | null>(null);
  const canWriteCatalog = useCanWrite('partbook');
  // A company already has the name of a vendor in this list (the notice links the two): another would duplicate it.
  // Until the list is known, no vendor is offered. NameConflictsNotice shares the query.
  const conflicts = usePartbookNameConflicts(partbookEnabled);
  const canAdd = partbookEnabled && canWriteCatalog && conflicts.isSuccess;
  const rows = ((vendors.data ?? []) as Vendor[]).filter((v) => !v.partbookCompanyId);

  const columns: DataColumn<Vendor>[] = [
    { key: 'name', header: t('vendors.name'), priority: 'primary', cell: (v) => v.name },
    { key: 'currency', header: t('vendors.currency'), cell: (v) => v.defaultCurrency },
    { key: 'status', header: t('vendors.status'), cell: (v) => (v.active ? null : <StatusBadge tone="neutral">{t('vendors.inactive')}</StatusBadge>) },
    { key: 'website', header: t('vendors.website'), cell: (v) => (v.website ? <SiteLink url={v.website} label={t('companies:openWebsiteOf', { name: v.name })} /> : null) },
  ];
  if (canAdd) {
    const taken = new Set(conflicts.data.map((c) => c.vendorId));
    columns.push({
      key: 'add', header: '',
      cell: (v) => (taken.has(v.id) ? null : <Button size="sm" variant="outline" onClick={() => setAdding(v)}><LuPlus />{t('vendors.addCompany')}</Button>),
    });
  }

  return (
    <>
      {partbookEnabled && <NameConflictsNotice />}
      {vendors.error && !vendors.data && (
        <Stack gap="3">
          <ErrorAlert error={vendors.error} />
          <Button size="sm" variant="outline" alignSelf="start" onClick={() => void vendors.refetch()}>{t('common:actions.retry')}</Button>
        </Stack>
      )}
      {rows.length > 0 && (
        <Stack gap="3">
          <TitleBar level={2} title={t('vendors.unlinkedTitle')} description={t('vendors.unlinkedIntro')} />
          <DataTable
            aria-label={t('vendors.unlinkedTitle')} rows={rows} columns={columns} getRowId={(v) => v.id}
            rowActions={(v) => [{ value: 'edit', icon: <LuPencil />, label: t('common:actions.edit'), onSelect: () => setEditing(v) }]}
          />
        </Stack>
      )}
      {/* Outside the list, so they stay open when a refetch empties it. */}
      <VendorModal vendor={editing} onClose={() => setEditing(null)} />
      <AddCompanyDialog vendor={adding} onClose={() => setAdding(null)} />
    </>
  );
}

/** For those who edit vendors: the vendors no company stands for, and the companies whose name one of them uses. */
export function UnlinkedVendors() {
  const { canEditVendors } = usePurchasingRoles();
  return canEditVendors ? <Content /> : null;
}
