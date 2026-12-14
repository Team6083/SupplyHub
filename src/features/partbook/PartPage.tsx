import { Button, Card, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FactList, TitleBar, toaster, type DataColumn } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuGitBranch, LuPencil, LuPlus, LuPower, LuPowerOff } from 'react-icons/lu';
import { useParams } from 'react-router';
import { PAGE_SIZE, useCursorStack } from '../../api/cursorPager';
import { useGetPart, useListPartVariants } from '../../api/partbook/generated/endpoints';
import type { Part } from '../../api/partbook/generated/model';
import { partKey, usePartStatus } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { usePartbookAccess } from '../../auth/useAccess';
import { CursorPager } from '../../components/CursorPager';
import { ErrorAlert } from '../../components/ErrorAlert';
import { LoadError, PageSkeleton } from '../../components/PageStates';
import { RouteAnchor, RouteButton } from '../../components/RouteLinks';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { Dialog } from '@chakra-ui/react';
import { paths } from '../../paths';
import { categoryPath } from './categories';
import { PartFlags, PartLink, StatusBadge } from './display';
import { PartEditForm } from './PartEditForm';
import { ManufacturerPartsSection, SupplierPartsSection } from './PartLinks';
import { PartParameters } from './PartParameters';
import { useCategories } from './reference';

/** One part (/parts/:id): its fields (edited in place), parameters, variants, manufacturer parts and supplier parts. */
export function PartPage() {
  const { t } = useTranslation('parts');
  const { id = '' } = useParams();
  const q = useGetPart(id, { query: { enabled: !!id } });
  const access = usePartbookAccess();
  const canWrite = access.status === 'granted' && access.canWrite;
  const { categories } = useCategories();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editingParam, setEditingParam] = useState(false);
  const status = usePartStatus(id);
  const reloadPart = async () => (await q.refetch()).data;
  const statusLatest = useLoadLatest(partKey(id), reloadPart, () => undefined, status.reset);

  if (q.isPending) return <PageSkeleton />;
  if (q.error || !q.data) return <LoadError error={q.error} />;
  const part = q.data;
  const reload = async () => (await q.refetch()).data;
  const active = part.status === 'active';

  const toggle = () => status.mutate({ version: part.version, action: active ? 'deactivate' : 'activate' }, {
    onSuccess: () => { setConfirming(false); toaster.success({ title: t(active ? 'deactivatedToast' : 'activatedToast') }); },
  });

  return (
    <Stack gap="6">
      <TitleBar
        level={1} title={part.name} after={<HStack gap="2" wrap="wrap"><StatusBadge status={part.status} /><PartFlags part={part} /></HStack>}
        description={part.description}
        end={canWrite && !editing && (
          <HStack gap="2" wrap="wrap">
            {part.isTemplate && <RouteButton variant="outline" to={paths.newVariant(part.id)}><LuGitBranch />{t('newVariant')}</RouteButton>}
            <Button variant="outline" onClick={() => setEditing(true)}><LuPencil />{t('common:actions.edit')}</Button>
            <Button variant="outline" onClick={() => { status.reset(); setConfirming(true); }}>
              {active ? <LuPowerOff /> : <LuPower />}{t(active ? 'common:actions.deactivate' : 'common:actions.activate')}
            </Button>
          </HStack>
        )}
      />
      {!confirming && !editing && !editingParam && <ErrorAlert error={status.error} locked={statusLatest.locked} onLoadLatest={() => void statusLatest.loadLatest()} loadingLatest={statusLatest.loading} />}
      <Card.Root>
        <Card.Body>
          {editing ? (
            <PartEditForm part={part} onDone={() => setEditing(false)} reload={reload} />
          ) : (
            <FactList
              items={[
                { label: t('category'), value: categoryPath(categories, part.categoryId) || part.categoryId },
                { label: t('unit'), value: part.unit ?? t('pieces') },
                { label: t('trackingMode'), value: t(`tracking.${part.trackingMode}`) },
                ...(part.variantOfId ? [{ label: t('variantOf'), value: <PartLink id={part.variantOfId} /> }] : []),
              ]}
            />
          )}
        </Card.Body>
      </Card.Root>
      <PartParameters part={part} canWrite={canWrite} reload={reload} onEditingChange={setEditingParam} />
      {part.isTemplate && <Variants part={part} />}
      <ManufacturerPartsSection part={part} canWrite={canWrite} />
      <SupplierPartsSection part={part} canWrite={canWrite} />
      <AppDialog open={confirming} onClose={() => { unlockConflict(partKey(id)); setConfirming(false); }} size="sm" title={t(active ? 'deactivateTitle' : 'activateTitle', { name: part.name })}>
        <Dialog.Body>
          <Stack gap="3">
            <Text>{t(active ? 'deactivateBody' : 'activateBody')}</Text>
            <ErrorAlert error={status.error} locked={statusLatest.locked} onLoadLatest={() => void statusLatest.loadLatest()} loadingLatest={statusLatest.loading} />
          </Stack>
        </Dialog.Body>
        <DialogFooter>
          <Button colorPalette={active ? 'red' : undefined} loading={status.isPending} disabled={statusLatest.locked} onClick={toggle}>
            {t(active ? 'common:actions.deactivate' : 'common:actions.activate')}
          </Button>
        </DialogFooter>
      </AppDialog>
    </Stack>
  );
}

function Variants({ part }: { part: Part }) {
  const { t } = useTranslation('parts');
  const pager = useCursorStack(part.id);
  const list = useListPartVariants(part.id, { status: 'all', limit: PAGE_SIZE, cursor: pager.cursors.at(-1) });
  const rows = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const columns: DataColumn<Part>[] = [
    { key: 'name', header: t('name'), priority: 'primary', cell: (p) => <RouteAnchor to={paths.part(p.id)}>{p.name}</RouteAnchor> },
    { key: 'status', header: t('statusLabel'), cell: (p) => <StatusBadge status={p.status} /> },
  ];
  return (
    <Stack gap="3" as="section" aria-label={t('variants')}>
      <TitleBar level={2} title={t('variants')} />
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <DataTable aria-label={t('variants')} rows={rows} columns={columns} getRowId={(p) => p.id} empty={<EmptyState icon={<LuPlus />} title={t('noVariants')} />} />
      )}
      <CursorPager page={pager.page} hasNext={nextCursor !== null} loading={list.isFetching} onPrevious={pager.previous} onNext={() => nextCursor && pager.next(nextCursor)} />
    </Stack>
  );
}
