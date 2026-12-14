import { Stack } from '@chakra-ui/react';
import { DataTable, EmptyState, TitleBar, type DataColumn } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { LuPackage } from 'react-icons/lu';
import { PAGE_SIZE, useCursorStack } from '../../api/cursorPager';
import { useListManufacturerParts, useListSupplierParts } from '../../api/partbook/generated/endpoints';
import type { ManufacturerPart, SupplierPart } from '../../api/partbook/generated/model';
import { CursorPager } from '../../components/CursorPager';
import { ErrorAlert } from '../../components/ErrorAlert';
import { PageSkeleton } from '../../components/PageStates';
import { ExternalUrl, PartLink, StatusBadge } from '../catalog/display';

/** The parts a company makes (its manufacturer parts), paged. */
export function CompanyManufacturerParts({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const pager = useCursorStack(companyId);
  const list = useListManufacturerParts({ companyId, limit: PAGE_SIZE, cursor: pager.cursors.at(-1) }, { query: { enabled: !!companyId } });
  const rows = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const columns: DataColumn<ManufacturerPart>[] = [
    { key: 'part', header: t('part'), priority: 'primary', cell: (m) => <PartLink id={m.partId} /> },
    { key: 'mpn', header: t('mpn'), cell: (m) => m.mpn },
    { key: 'url', header: t('url'), priority: 'secondary', cell: (m) => (m.url ? <ExternalUrl url={m.url} label={t('openUrl')} /> : null) },
    { key: 'status', header: t('status'), cell: (m) => <StatusBadge status={m.status} /> },
  ];
  return (
    <Stack gap="3">
      <TitleBar level={2} title={t('manufacturerParts')} />
      {list.isPending && <PageSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable aria-label={t('manufacturerParts')} rows={rows} columns={columns} getRowId={(m) => m.id} empty={<EmptyState size="sm" icon={<LuPackage />} title={t('noManufacturerParts')} />} />
      )}
      <CursorPager page={pager.page} hasNext={nextCursor !== null} loading={list.isFetching} onPrevious={pager.previous} onNext={() => nextCursor && pager.next(nextCursor)} />
    </Stack>
  );
}

/** The parts a company sells (its supplier parts), paged. */
export function CompanySupplierParts({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const pager = useCursorStack(companyId);
  const list = useListSupplierParts({ companyId, limit: PAGE_SIZE, cursor: pager.cursors.at(-1) }, { query: { enabled: !!companyId } });
  const rows = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const columns: DataColumn<SupplierPart>[] = [
    { key: 'part', header: t('part'), priority: 'primary', cell: (s) => <PartLink id={s.partId} /> },
    { key: 'sku', header: t('sku'), cell: (s) => s.sku },
    { key: 'pack', header: t('pack'), cell: (s) => `${s.packQuantity}${s.packUnit ? ` ${s.packUnit}` : ''}` },
    { key: 'url', header: t('url'), priority: 'secondary', cell: (s) => (s.url ? <ExternalUrl url={s.url} label={t('openUrl')} /> : null) },
    { key: 'status', header: t('status'), cell: (s) => <StatusBadge status={s.status} /> },
  ];
  return (
    <Stack gap="3">
      <TitleBar level={2} title={t('supplierParts')} />
      {list.isPending && <PageSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable aria-label={t('supplierParts')} rows={rows} columns={columns} getRowId={(s) => s.id} empty={<EmptyState size="sm" icon={<LuPackage />} title={t('noSupplierParts')} />} />
      )}
      <CursorPager page={pager.page} hasNext={nextCursor !== null} loading={list.isFetching} onPrevious={pager.previous} onNext={() => nextCursor && pager.next(nextCursor)} />
    </Stack>
  );
}
