import { Button, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FilterBar, TitleBar, type DataColumn } from '@team6083/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBuilding, LuPlus } from 'react-icons/lu';
import { useSearchParams } from 'react-router';
import { cursorPages } from '../../api/cursorPages';
import { useListCompaniesInfinite } from '../../api/partbook/generated/endpoints';
import type { Company, ListCompaniesParams } from '../../api/partbook/generated/model';
import { usePartbookAccess } from '../../auth/useAccess';
import { AliasList } from '../../components/AliasList';
import { ErrorAlert } from '../../components/ErrorAlert';
import { FilterSelect } from '../../components/FilterSelect';
import { ListSkeleton } from '../../components/PageStates';
import { RouteAnchor, RouteButton } from '../../components/RouteLinks';
import { useDraftText } from '../../hooks/useDraftText';
import { paths } from '../../paths';
import { CompanyRoles } from './CompanyRoles';
import { ExternalUrl } from './display';

type CompanyType = '' | 'manufacturer' | 'supplier';

const typeFilter = (type: CompanyType): ListCompaniesParams =>
  type === 'manufacturer' ? { isManufacturer: true } : type === 'supplier' ? { isSupplier: true } : {};

/** The company list (/companies): search and type filter live in the URL query string. */
export function CompaniesPage() {
  const { t } = useTranslation('companies');
  const access = usePartbookAccess();
  const canEdit = access.status === 'granted' && access.canWrite;
  const [search, setSearch] = useSearchParams();
  const q = search.get('q') ?? '';
  const type: CompanyType = search.get('type') === 'manufacturer' ? 'manufacturer' : search.get('type') === 'supplier' ? 'supplier' : '';

  const update = useCallback(
    (next: { q?: string; type?: CompanyType }, replace = false) => {
      setSearch(
        (prev) => {
          const s = new URLSearchParams(prev);
          const nq = next.q ?? s.get('q') ?? '';
          const nt = next.type ?? s.get('type') ?? '';
          if (nq.trim()) s.set('q', nq.trim()); else s.delete('q');
          if (nt) s.set('type', nt); else s.delete('type');
          return s;
        },
        { replace },
      );
    },
    [setSearch],
  );
  const commitText = useCallback((text: string) => update({ q: text }, true), [update]);
  const [text, setText] = useDraftText(q, commitText);

  const list = useListCompaniesInfinite({ q: q.trim() || undefined, ...typeFilter(type) }, { query: cursorPages });
  const companies = list.data?.pages.flatMap((p) => p.items) ?? [];

  const columns: DataColumn<Company>[] = [
    {
      key: 'name', header: t('name'), priority: 'primary',
      cell: (c) => <RouteAnchor to={paths.company(c.id)}>{c.name}</RouteAnchor>,
    },
    { key: 'aliases', header: t('aliases'), priority: 'secondary', cell: (c) => <AliasList aliases={c.aliases} /> },
    { key: 'type', header: t('type'), cell: (c) => <CompanyRoles company={c} /> },
    { key: 'currency', header: t('currency'), cell: (c) => c.defaultCurrency ?? '—' },
    { key: 'website', header: t('website'), priority: 'secondary', cell: (c) => (c.website ? <ExternalUrl url={c.website} label={t('openWebsiteOf', { name: c.name })} /> : null) },
  ];

  return (
    <Stack gap="4">
      <TitleBar level={1} title={t('title')} end={canEdit && (
        <RouteButton size="sm" to={paths.newCompany} aria-label={t('create')}><LuPlus /><Text as="span" hideBelow="md">{t('create')}</Text></RouteButton>
      )} />
      <FilterBar
        mb="0"
        search={{ value: text, onChange: setText, placeholder: t('search') }}
        activeCount={type ? 1 : 0}
        onClear={() => update({ type: '' })}
      >
        <FilterSelect
          label={t('type')} value={type} onChange={(v) => update({ type: v as CompanyType })} allLabel={t('allTypes')}
          options={[{ value: 'supplier', label: t('supplier') }, { value: 'manufacturer', label: t('manufacturer') }]}
        />
      </FilterBar>
      {list.isPending && <ListSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable
          aria-label={t('title')} rows={companies} columns={columns} getRowId={(c) => c.id}
          empty={<EmptyState icon={<LuBuilding />} title={t('empty')} />}
        />
      )}
      {list.hasNextPage && (
        <HStack>
          <Button size="sm" variant="outline" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('common:actions.loadMore')}</Button>
        </HStack>
      )}
    </Stack>
  );
}
