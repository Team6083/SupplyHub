import { HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FilterBar, TitleBar, type DataColumn } from '@team6083/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBuilding, LuPlus } from 'react-icons/lu';
import { useNavigate, useSearchParams } from 'react-router';
import { PAGE_SIZE, readCursors, withCursors } from '../api/cursorPager';
import { useListCompanies } from '../api/partbook/generated/endpoints';
import type { Company, ListCompaniesParams } from '../api/partbook/generated/model';
import { BackendSection } from '../auth/BackendSection';
import { isNoAccess, useCanWrite } from '../auth/useAccess';
import { NoCatalogAccess } from '../features/catalog/NoCatalogAccess';
import { AliasList } from '../components/AliasList';
import { CursorPager } from '../components/CursorPager';
import { ErrorAlert } from '../components/ErrorAlert';
import { FilterSelect } from '../components/FilterSelect';
import { ListSkeleton } from '../components/PageStates';
import { RouteAnchor, RouteButton } from '../components/RouteLinks';
import { useDraftText } from '../hooks/useDraftText';
import { paths } from '../paths';
import { CompanyDialog } from '../features/companies/CompanyForm';
import { CompanyRoles } from '../features/companies/CompanyRoles';
import { SiteLink } from '../features/catalog/display';
import { ManagedBadge } from '../features/catalog/ManagedBadge';
import { UnlinkedVendors } from '../features/vendors/UnlinkedVendors';

type CompanyType = '' | 'manufacturer' | 'supplier';

const typeFilter = (type: CompanyType): ListCompaniesParams =>
  type === 'manufacturer' ? { isManufacturer: true } : type === 'supplier' ? { isSupplier: true } : {};

/** The company list (/companies): search and type filter live in the URL query string. */
export function CompaniesPage({ creating = false }: { creating?: boolean }) {
  const { t } = useTranslation('companies');
  const canEdit = useCanWrite('partbook');
  const navigate = useNavigate();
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

  // The page is in the URL with the filters: one cursor per page after the first.
  const cursors = readCursors(search);
  const list = useListCompanies({ q: q.trim() || undefined, ...typeFilter(type), limit: PAGE_SIZE, cursor: cursors.at(-1) });
  const companies = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;

  const columns: DataColumn<Company>[] = [
    {
      key: 'name', header: t('name'), priority: 'primary',
      cell: (c) => <HStack gap="2" wrap="wrap"><RouteAnchor to={paths.company(c.id)}>{c.name}</RouteAnchor><ManagedBadge record={c} /></HStack>,
    },
    { key: 'aliases', header: t('aliases'), priority: 'secondary', cell: (c) => <AliasList aliases={c.aliases} /> },
    { key: 'type', header: t('type'), cell: (c) => <CompanyRoles company={c} /> },
    { key: 'currency', header: t('currency'), priority: 'secondary', cell: (c) => c.defaultCurrency },
    { key: 'website', header: t('website'), cell: (c) => (c.website ? <SiteLink url={c.website} label={t('openWebsiteOf', { name: c.name })} /> : null) },
  ];

  // The list is this page's primary data: when it is denied, the whole page is the no-access page.
  if (isNoAccess(list.error)) return <NoCatalogAccess />;

  return (
    <Stack gap="6">
      <TitleBar level={1} title={t('title')} end={canEdit && (
        <RouteButton size="sm" to={paths.newCompany} aria-label={t('create')}><LuPlus /><Text as="span" hideBelow="md">{t('create')}</Text></RouteButton>
      )} />
      <FilterBar
        // The API takes no longer `q`, and the search box has no maxLength of its own to set.
        search={{ value: text, onChange: (v) => setText(v.slice(0, 200)), placeholder: t('search') }}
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
          onRowClick={(c, e) => (e.metaKey || e.ctrlKey ? window.open(paths.company(c.id), '_blank') : void navigate(paths.company(c.id)))}
          empty={<EmptyState icon={<LuBuilding />} title={t('empty')} />}
        />
      )}
      {creating && (
        <CompanyDialog open company={null} onSaved={(c) => void navigate(paths.company(c.id))} onClose={() => void navigate(paths.companies)} />
      )}
      <CursorPager
        page={cursors.length + 1} hasNext={nextCursor !== null} loading={list.isFetching}
        onPrevious={() => setSearch(withCursors(search, cursors.slice(0, -1)))}
        onNext={() => nextCursor && setSearch(withCursors(search, [...cursors, nextCursor]))}
      />
      <BackendSection service="procurementHub">
        <UnlinkedVendors />
      </BackendSection>
    </Stack>
  );
}
