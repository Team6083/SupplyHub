import { Button, Card, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FactList, TitleBar, type DataColumn } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPackage, LuPencil } from 'react-icons/lu';
import { useParams } from 'react-router';
import { cursorPages } from '../../api/cursorPages';
import { useGetCompany, useListManufacturerPartsInfinite, useListSupplierPartsInfinite } from '../../api/partbook/generated/endpoints';
import type { ManufacturerPart, SupplierPart } from '../../api/partbook/generated/model';
import { usePartbookAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { LoadError, PageSkeleton } from '../../components/PageStates';
import { AliasList } from '../../components/AliasList';
import { CompanyForm } from './CompanyForm';
import { CompanyRoles } from './CompanyRoles';
import { ExternalUrl, PartLink, StatusBadge } from './display';

/** One company (/companies/:id): its facts (edited in place by maintainers) and the parts it makes and sells. */
export function CompanyPage() {
  const { t } = useTranslation('companies');
  const { id = '' } = useParams();
  const q = useGetCompany(id, { query: { enabled: !!id } });
  const access = usePartbookAccess();
  const canEdit = access.status === 'granted' && access.canWrite;
  const [editing, setEditing] = useState(false);

  if (q.isPending) return <PageSkeleton />;
  if (q.error || !q.data) return <LoadError error={q.error} />;
  const c = q.data;

  return (
    <Stack gap="4">
      <TitleBar
        level={1} title={c.name} after={<CompanyRoles company={c} />}
        description={c.description}
        end={canEdit && !editing && <Button size="sm" variant="outline" onClick={() => setEditing(true)}><LuPencil />{t('common:actions.edit')}</Button>}
      />
      <Card.Root size="sm">
        <Card.Body>
          {editing ? (
            <CompanyForm
              company={c}
              onSaved={() => setEditing(false)}
              onCancel={() => setEditing(false)}
              reload={async () => (await q.refetch()).data}
            />
          ) : (
            <FactList
              items={[
                { label: t('website'), value: <ExternalUrl url={c.website} label={t('openWebsiteOf', { name: c.name })} /> },
                { label: t('aliases'), value: <AliasList aliases={c.aliases} visible={5} /> },
                { label: t('currency'), value: c.defaultCurrency ?? '—' },
              ]}
            />
          )}
        </Card.Body>
      </Card.Root>
      <Text fontSize="sm" color="fg.muted">{t('syncNote')}</Text>
      <ManufacturerParts companyId={id} />
      <SupplierParts companyId={id} />
    </Stack>
  );
}

function ManufacturerParts({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const list = useListManufacturerPartsInfinite({ companyId }, { query: { ...cursorPages, enabled: !!companyId } });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const columns: DataColumn<ManufacturerPart>[] = [
    { key: 'part', header: t('part'), priority: 'primary', cell: (m) => <PartLink id={m.partId} /> },
    { key: 'mpn', header: t('mpn'), cell: (m) => m.mpn },
    { key: 'url', header: t('url'), priority: 'secondary', cell: (m) => (m.url ? <ExternalUrl url={m.url} label={t('openUrl')} /> : null) },
    { key: 'status', header: t('status'), cell: (m) => <StatusBadge status={m.status} /> },
  ];
  return (
    <Stack gap="2">
      <TitleBar level={2} title={t('manufacturerParts')} />
      {list.isPending && <PageSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable aria-label={t('manufacturerParts')} rows={rows} columns={columns} getRowId={(m) => m.id} empty={<EmptyState icon={<LuPackage />} title={t('noManufacturerParts')} />} />
      )}
      {list.hasNextPage && (
        <HStack><Button size="sm" variant="outline" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('common:actions.loadMore')}</Button></HStack>
      )}
    </Stack>
  );
}

function SupplierParts({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const list = useListSupplierPartsInfinite({ companyId }, { query: { ...cursorPages, enabled: !!companyId } });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const columns: DataColumn<SupplierPart>[] = [
    { key: 'part', header: t('part'), priority: 'primary', cell: (s) => <PartLink id={s.partId} /> },
    { key: 'sku', header: t('sku'), cell: (s) => s.sku },
    { key: 'pack', header: t('pack'), cell: (s) => `${s.packQuantity}${s.packUnit ? ` ${s.packUnit}` : ''}` },
    { key: 'url', header: t('url'), priority: 'secondary', cell: (s) => (s.url ? <ExternalUrl url={s.url} label={t('openUrl')} /> : null) },
    { key: 'status', header: t('status'), cell: (s) => <StatusBadge status={s.status} /> },
  ];
  return (
    <Stack gap="2">
      <TitleBar level={2} title={t('supplierParts')} />
      {list.isPending && <PageSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable aria-label={t('supplierParts')} rows={rows} columns={columns} getRowId={(s) => s.id} empty={<EmptyState icon={<LuPackage />} title={t('noSupplierParts')} />} />
      )}
      {list.hasNextPage && (
        <HStack><Button size="sm" variant="outline" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('common:actions.loadMore')}</Button></HStack>
      )}
    </Stack>
  );
}
