import { HStack, Stack } from '@chakra-ui/react';
import { DataTable, EmptyState, TitleBar, type DataColumn } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { LuPackage } from 'react-icons/lu';
import { PAGE_SIZE, useCursorStack } from '../../api/cursorPager';
import { useListManufacturerParts, useListSupplierParts } from '../../api/partbook/generated/endpoints';
import type { ManufacturerPartListItem, SupplierPartListItem } from '../../api/partbook/generated/model';
import { CursorPager } from '../../components/CursorPager';
import { ErrorAlert } from '../../components/ErrorAlert';
import { PageSkeleton } from '../../components/PageStates';
import { CopyableCode, DescriptionTip, PartLink, SiteLink, SkuWithBarcode, StatusBadge } from '../catalog/display';

/** The parts a company makes (its manufacturer parts), paged. A server older than `include` sends no `part`. */
export function CompanyManufacturerParts({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const pager = useCursorStack(companyId);
  const list = useListManufacturerParts({ companyId, include: 'part', limit: PAGE_SIZE, cursor: pager.cursors.at(-1) }, { query: { enabled: !!companyId } });
  const rows = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const columns: DataColumn<ManufacturerPartListItem>[] = [
    { key: 'part', header: t('part'), priority: 'primary', cell: (m) => <HStack gap="2" wrap="wrap"><PartLink id={m.partId} name={m.part?.name} /><StatusBadge status={m.status} /><DescriptionTip text={m.description} record={m.mpn} /></HStack> },
    { key: 'mpn', header: t('mpn'), cell: (m) => (m.mpn ? <CopyableCode value={m.mpn} /> : null) },
    { key: 'url', header: t('url'), cell: (m) => (m.url ? <SiteLink url={m.url} label={t('openUrl')} /> : null) },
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
  const list = useListSupplierParts({ companyId, include: 'part', limit: PAGE_SIZE, cursor: pager.cursors.at(-1) }, { query: { enabled: !!companyId } });
  const rows = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const columns: DataColumn<SupplierPartListItem>[] = [
    { key: 'part', header: t('part'), priority: 'primary', cell: (s) => <HStack gap="2" wrap="wrap"><PartLink id={s.partId} name={s.part?.name} /><StatusBadge status={s.status} /><DescriptionTip text={s.description} record={s.sku || s.url || s.id} /></HStack> },
    { key: 'sku', header: t('sku'), cell: (s) => (s.gtin ? <SkuWithBarcode sku={s.sku} gtin={s.gtin} /> : s.sku ? <CopyableCode value={s.sku} /> : null) },
    { key: 'pack', header: t('pack'), cell: (s) => `${s.packQuantity}${s.packUnit ? ` ${s.packUnit}` : ''}` },
    { key: 'url', header: t('url'), cell: (s) => (s.url ? <SiteLink url={s.url} label={t('openUrl')} /> : null) },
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
