import { orderLabel } from '../features/labels';
import { Badge, Button, HStack, Stack, Switch } from '@chakra-ui/react';
import { PersonAvatar } from '../components/PersonAvatar';
import { DataTable, EmptyState, FilterBar, type DataColumn } from '@team6083/ui';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LuPlus, LuShoppingCart } from 'react-icons/lu';
import { useTeams } from '../api/procurementHub/teams';
import type { VendorOrderSummary } from '../api/procurementHub/types';
import { useVendorOrderPage, type OrderFilters } from '../api/procurementHub/vendorOrders';
import { useVendors } from '../api/procurementHub/vendors';
import { usePurchasingRoles } from '../auth/usePurchasingRoles';
import { FilterSelect } from '../components/FilterSelect';
import { ErrorAlert } from '../components/ErrorAlert';
import { ListSkeleton } from '../components/PageStates';
import { RouteAnchor } from '../components/RouteLinks';
import { SectionActions } from '../components/SectionLayout';
import { useBaseCurrency } from '../api/procurementHub/meta';
import { shortDate } from '../features/dates';
import { formatMoney } from '../features/money';
import { personName } from '../features/people';
import { CreateOrderModal } from '../features/orders/CreateOrderModal';
import { isEndedOrder } from '../features/orders/ended';
import { OrderProgressBadges, OrderStatusBadge, ProvisionalTip } from '../features/orders/StatusBadges';
import { paths } from '../paths';
import { readCursors, withCursors } from '../api/cursorPager';
import { CursorPager } from '../components/CursorPager';
import { useDraftText } from '../hooks/useDraftText';

/** The filters, each a URL parameter of the same name. */
const FILTERS = ['status', 'vendorId', 'teamId', 'ownerId', 'buyerId', 'completed', 'receivingState', 'accountingState'] as const;

/** Vendor orders the caller can see; regular users only reach the ones holding their team's lines and those they buy. */
export function VendorOrdersPage() {
  const { t, i18n } = useTranslation('purchasing');
  const baseCurrency = useBaseCurrency();
  // Purchasers have no Admin entry: this is their way to the rates their orders are converted with.
  const { isPurchaser } = usePurchasingRoles();
  const [search, setSearch] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const filters: OrderFilters = Object.fromEntries(FILTERS.map((k) => [k, search.get(k) || undefined]));
  const q = search.get('q') ?? '';
  const showEnded = search.get('ended') === '1';

  const update = useCallback(
    (next: Partial<Record<keyof OrderFilters | 'ended', string>>, replace = false) => {
      setSearch(
        (prev) => {
          const s = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(next)) {
            // Not trimmed: the search box follows the URL while it is typed in. The request trims.
            if (value.trim()) s.set(key, value); else s.delete(key);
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
  const list = useVendorOrderPage({ ...filters, q }, cursors.at(-1));
  const vendors = useVendors(true).data ?? [];
  const teams = useTeams().data ?? [];
  const loaded = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  // A status filter or the completed progress filter may target ended orders, so hiding applies only without them. The
  // API cannot leave them out, so a page may show fewer rows than it holds.
  const hideEnded = !showEnded && !filters.status && filters.completed !== 'true';
  const rows = hideEnded ? loaded.filter((o) => !isEndedOrder(o)) : loaded;
  const set = (k: keyof OrderFilters) => (v: string) => update({ [k]: v });
  const activeCount = FILTERS.filter((k) => filters[k]).length + (showEnded ? 1 : 0);

  const columns: DataColumn<VendorOrderSummary>[] = [
    { key: 'no', header: t('list.number'), priority: 'primary', cell: (o) => <RouteAnchor to={paths.vendorOrder(o.id)}>{orderLabel(o.number)}</RouteAnchor> },
    { key: 'vendor', header: t('list.vendor'), cell: (o) => o.vendorName },
    { key: 'status', header: t('line.status'), cell: (o) => <HStack gap="2"><OrderStatusBadge status={o.status} />{o.provisional && <ProvisionalTip />}</HStack> },
    { key: 'progress', header: t('progress.title'), cell: (o) => <HStack gap="2" wrap={{ base: 'wrap', md: 'nowrap' }}><OrderProgressBadges order={o} /></HStack> },
    { key: 'owners', header: t('list.owners'), priority: 'secondary', cell: (o) => (o.owners.length === 0 ? '—' : (
      <HStack gap="1">{o.owners.map((x) => <PersonAvatar key={x.id} name={personName(x)} />)}</HStack>
    )) },
    { key: 'buyers', header: t('list.buyers'), priority: 'secondary', cell: (o) => (o.buyers.length === 0 ? '—' : (
      <HStack gap="1">{o.buyers.map((x) => <PersonAvatar key={x.id} name={personName(x)} />)}</HStack>
    )) },
    { key: 'ext', header: t('details.externalNo'), priority: 'secondary', cell: (o) => o.externalOrderNo || '—' },
    { key: 'teams', header: t('list.teams'), priority: 'secondary', cell: (o) => o.teamIds.map((id) => teams.find((x) => x.id === id)?.name ?? t('common:unknownTeam')).join(', ') },
    { key: 'lines', header: t('list.lines'), numeric: true, cell: (o) => (o.restricted ? <Badge variant="outline">{t('list.visibleLines', { count: o.lineCount })}</Badge> : o.lineCount) },
    { key: 'net', header: t('breakdown.net'), numeric: true, cell: (o) => (o.restricted ? '—' : formatMoney(o.netBase, baseCurrency, i18n.language)) },
    { key: 'placed', header: t('details.placedAt'), priority: 'secondary', cell: (o) => shortDate(o.placedAt) },
  ];

  return (
    <Stack gap="4">
      {isPurchaser && (
        <SectionActions>
          <RouteAnchor to={paths.referenceRates} textStyle="sm" me="2">{t('common:nav.rates')}</RouteAnchor>
          <Button size="sm" onClick={() => setCreating(true)}><LuPlus />{t('list.new')}</Button>
        </SectionActions>
      )}
      <FilterBar
        mb="0" search={{ value: text, onChange: setText, placeholder: t('list.search') }} activeCount={activeCount}
        onClear={() => update({ ...Object.fromEntries(FILTERS.map((k) => [k, ''])), ended: '' })}
      >
        <FilterSelect label={t('line.status')} value={filters.status} onChange={set('status')} allLabel={t('list.all')} options={['draft', 'placed', 'cancelled'].map((s) => ({ value: s, label: t(`orderStatus.${s}`) }))} />
        <FilterSelect label={t('progress.title')} value={filters.completed} onChange={set('completed')} allLabel={t('list.all')} options={[{ value: 'false', label: t('progress.notCompleted') }, { value: 'true', label: t('progress.completed') }]} />
        <FilterSelect label={t('progress.receiving')} value={filters.receivingState} onChange={set('receivingState')} allLabel={t('list.all')} options={['none', 'partial', 'closed'].map((s) => ({ value: s, label: t(`progress.receivingState.${s}`) }))} />
        <FilterSelect label={t('progress.accounting')} value={filters.accountingState} onChange={set('accountingState')} allLabel={t('list.all')} options={['incomplete', 'provisional', 'final'].map((s) => ({ value: s, label: t(`progress.accountingState.${s}`) }))} />
        <FilterSelect label={t('list.vendor')} value={filters.vendorId} onChange={set('vendorId')} allLabel={t('list.all')} options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
        <FilterSelect label={t('line.team')} value={filters.teamId} onChange={set('teamId')} allLabel={t('list.all')} options={teams.map((x) => ({ value: x.id, label: x.name }))} />
        <FilterSelect label={t('list.owner')} value={filters.ownerId} onChange={set('ownerId')} allLabel={t('list.all')} options={[{ value: 'me', label: t('list.ownerMine') }]} />
        <FilterSelect label={t('list.buyer')} value={filters.buyerId} onChange={set('buyerId')} allLabel={t('list.all')} options={[{ value: 'me', label: t('list.buyerMine') }]} />
        <Switch.Root size="sm" checked={showEnded} onCheckedChange={(e) => update({ ended: e.checked ? '1' : '' })}>
          <Switch.HiddenInput />
          <Switch.Control />
          <Switch.Label>{t('list.showEnded')}</Switch.Label>
        </Switch.Root>
      </FilterBar>
      {list.isPending && <ListSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable
          aria-label={t('list.title')} rows={rows} columns={columns} getRowId={(o) => o.id}
          empty={<EmptyState icon={<LuShoppingCart />} title={t(loaded.length ? 'list.onlyEnded' : 'list.empty')} />}
        />
      )}
      <CursorPager
        page={cursors.length + 1} hasNext={nextCursor !== null} loading={list.isFetching}
        onPrevious={() => setSearch(withCursors(search, cursors.slice(0, -1)))}
        onNext={() => nextCursor && setSearch(withCursors(search, [...cursors, nextCursor]))}
      />
      <CreateOrderModal open={creating} onClose={() => setCreating(false)} />
    </Stack>
  );
}
