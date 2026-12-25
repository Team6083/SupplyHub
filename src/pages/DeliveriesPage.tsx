import { deliveryLabel } from '../features/labels';
import { Input, Stack } from '@chakra-ui/react';
import { DataTable, EmptyState, FilterBar, type DataColumn } from '@team6083/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPackageOpen } from 'react-icons/lu';
import { useSearchParams } from 'react-router';
import { readCursors, withCursors } from '../api/cursorPager';
import { useDeliveryList } from '../api/procurementHub/deliveries';
import type { DeliverySummary } from '../api/procurementHub/types';
import { CursorPager } from '../components/CursorPager';
import { FilterSelect } from '../components/FilterSelect';
import { ErrorAlert } from '../components/ErrorAlert';
import { RouteAnchor } from '../components/RouteLinks';
import { FormField } from '../components/ui/field';
import { shortDate, shortDay } from '../features/dates';
import { useDraftText } from '../hooks/useDraftText';
import { VoidedBadge } from '../features/receiving/StatusBadges';
import { paths } from '../paths';
import { ListSkeleton } from '../components/PageStates';
import { StatusBadge } from '../components/StatusBadge';

/** The filters in the URL. Voided boxes are hidden until asked for (`voided=all` for both); that default is not a filter the user set. */
type Filter = 'q' | 'voided' | 'from' | 'to';

/** /deliveries: every registered box, newest first, under the Receiving tab of Purchasing. Search, filters and page live in the URL. */
export function DeliveriesPage() {
  const { t } = useTranslation('receiving');
  const [search, setSearch] = useSearchParams();
  const q = search.get('q') ?? '';
  const voidedParam = search.get('voided');
  const voided = voidedParam === 'true' ? 'true' : voidedParam === 'all' ? undefined : 'false';
  const from = search.get('from') ?? '';
  const to = search.get('to') ?? '';

  const update = useCallback(
    (next: Partial<Record<Filter, string>>, replace = false) => {
      setSearch(
        (prev) => {
          const s = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(next)) {
            if (value.trim()) s.set(key, value.trim()); else s.delete(key);
          }
          s.delete('cursor'); // another filter starts at the first page
          return s;
        },
        { replace },
      );
    },
    [setSearch],
  );
  const commitText = useCallback((text: string) => update({ q: text }, true), [update]);
  const [text, setText] = useDraftText(q, commitText);

  const cursors = readCursors(search);
  const list = useDeliveryList({ voided, from, to, q }, cursors.at(-1));
  const rows = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const activeCount = [voided !== 'false', from, to].filter(Boolean).length;

  const columns: DataColumn<DeliverySummary>[] = [
    { key: 'no', header: t('list.number'), priority: 'primary', cell: (d) => <RouteAnchor to={paths.delivery(d.id)}>{deliveryLabel(d.number)}</RouteAnchor> },
    { key: 'received', header: t('box.receivedAt'), cell: (d) => shortDay(d.receivedAt) },
    { key: 'source', header: t('box.source'), cell: (d) => d.source || '—' },
    { key: 'lines', header: t('list.lines'), numeric: true, cell: (d) => d.lineCount },
    {
      key: 'state', header: t('list.state'),
      cell: (d) => (d.voided ? <VoidedBadge /> : d.pendingLineCount > 0
        ? <StatusBadge tone="attention">{t('list.pending', { count: d.pendingLineCount })}</StatusBadge>
        : <StatusBadge tone="done">{t('list.done')}</StatusBadge>),
    },
    { key: 'note', header: t('box.note'), priority: 'secondary', cell: (d) => d.note || '—' },
    { key: 'created', header: t('list.created'), priority: 'secondary', cell: (d) => shortDate(d.createdAt) },
  ];

  return (
    <Stack gap="4">
      <RouteAnchor to={paths.receiving} alignSelf="flex-start">{t('list.back')}</RouteAnchor>
      <FilterBar
        mb="0" search={{ value: text, onChange: setText, placeholder: t('list.search') }} activeCount={activeCount}
        onClear={() => update({ voided: '', from: '', to: '' })}
      >
        <FilterSelect
          label={t('list.voidedFilter')} value={voided} allLabel={t('list.all')}
          onChange={(v) => update({ voided: v === 'true' ? 'true' : v === 'false' ? '' : 'all' })}
          options={[{ value: 'false', label: t('list.active') }, { value: 'true', label: t('voided') }]}
        />
        <FormField label={t('list.from')}>
          <Input size="sm" type="date" value={from} onChange={(e) => update({ from: e.currentTarget.value }, true)} />
        </FormField>
        <FormField label={t('list.to')}>
          <Input size="sm" type="date" value={to} onChange={(e) => update({ to: e.currentTarget.value }, true)} />
        </FormField>
      </FilterBar>
      {list.isPending && <ListSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable
          aria-label={t('list.title')} rows={rows} columns={columns} getRowId={(d) => d.id}
          empty={<EmptyState icon={<LuPackageOpen />} title={t('list.empty')} />}
        />
      )}
      <CursorPager
        page={cursors.length + 1} hasNext={nextCursor !== null} loading={list.isFetching}
        onPrevious={() => setSearch(withCursors(search, cursors.slice(0, -1)))}
        onNext={() => nextCursor && setSearch(withCursors(search, [...cursors, nextCursor]))}
      />
    </Stack>
  );
}
