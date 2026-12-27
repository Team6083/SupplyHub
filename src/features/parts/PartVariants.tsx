import { HStack, Stack } from '@chakra-ui/react';
import { DataTable, EmptyState, TitleBar, type DataColumn } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { LuPlus } from 'react-icons/lu';
import { PAGE_SIZE, useCursorStack } from '../../api/cursorPager';
import { useListPartVariants } from '../../api/partbook/generated/endpoints';
import type { Part } from '../../api/partbook/generated/model';
import { CursorPager } from '../../components/CursorPager';
import { ErrorAlert } from '../../components/ErrorAlert';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { StatusBadge } from '../catalog/display';
import { hasImages, WithThumbnail } from '../catalog/PartImage';
import { emptyFilters, partListPath } from './partFilters';

/** The variants of a template part, paged. */
export function PartVariants({ part }: { part: Part }) {
  const { t } = useTranslation('parts');
  const pager = useCursorStack(part.id);
  const list = useListPartVariants(part.id, { status: 'all', limit: PAGE_SIZE, cursor: pager.cursors.at(-1) });
  const rows = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const thumbnails = hasImages(rows.map((p) => p.effectiveImages));
  const columns: DataColumn<Part>[] = [
    { key: 'name', header: t('name'), priority: 'primary', cell: (p) => (
      <WithThumbnail images={p.effectiveImages} slot={thumbnails} align="center">
        <HStack gap="2" wrap="wrap"><RouteAnchor to={paths.part(p.id)}>{p.name}</RouteAnchor><StatusBadge status={p.status} /></HStack>
      </WithThumbnail>
    ) },
  ];
  return (
    <Stack gap="3" as="section" aria-label={t('variants')}>
      <TitleBar level={2} title={t('variants')} end={rows.length > 0 && (
        // The list has the filters and parameter columns. Variants are in their template part's category.
        <RouteAnchor to={partListPath({ ...emptyFilters, categoryId: part.categoryId, status: 'all', variantOf: part.id })} textStyle="sm">{t('showInList')}</RouteAnchor>
      )} />
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable aria-label={t('variants')} rows={rows} columns={columns} getRowId={(p) => p.id} empty={<EmptyState size="sm" icon={<LuPlus />} title={t('noVariants')} />} />
      )}
      <CursorPager page={pager.page} hasNext={nextCursor !== null} loading={list.isFetching} onPrevious={pager.previous} onNext={() => nextCursor && pager.next(nextCursor)} />
    </Stack>
  );
}
