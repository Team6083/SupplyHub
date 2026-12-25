import { Button, Stack, Switch } from '@chakra-ui/react';
import { EmptyState, FilterBar } from '@team6083/ui';
import { LuPackage, LuPlus } from 'react-icons/lu';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { readCursors, withCursors } from '../api/cursorPager';
import { useBatchPage } from '../api/procurementHub/batches';
import { useMe } from '../api/procurementHub/me';
import { useTeams } from '../api/procurementHub/teams';
import type { BatchStatus } from '../api/procurementHub/types';
import { CursorPager } from '../components/CursorPager';
import { FilterSelect } from '../components/FilterSelect';
import { ErrorAlert } from '../components/ErrorAlert';
import { useDraftText } from '../hooks/useDraftText';
import { CreateBatchModal } from '../features/batches/CreateBatchModal';
import { isEndedBatch } from '../features/batches/ended';
import { BatchTable } from '../features/batches/BatchTable';
import { ListSkeleton } from '../components/PageStates';
import { SectionActions } from '../components/SectionLayout';

const BATCH_STATUSES: BatchStatus[] = ['proposal_draft', 'proposed', 'proposal_rejected', 'draft', 'collecting', 'reviewing', 'purchasing', 'receiving', 'completed', 'cancelled'];

/** The batch list (/batches): search, filters and the page live in the URL query string. */
export function BatchesPage() {
  const { t } = useTranslation('batches');
  const { memberships } = useMe();
  const teams = useTeams();
  const [search, setSearch] = useSearchParams();
  const teamId = search.get('team') ?? '';
  const status = BATCH_STATUSES.find((s) => s === search.get('status')) ?? '';
  const q = search.get('q') ?? '';
  const showEnded = search.get('ended') === '1';

  const update = useCallback(
    (next: Partial<Record<'team' | 'status' | 'q' | 'ended', string>>, replace = false) => {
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
  const [creating, setCreating] = useState(false);

  const cursors = readCursors(search);
  const list = useBatchPage({ teamId: teamId || undefined, status: status || undefined, q }, cursors.at(-1));
  const loaded = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  // A status filter may target ended batches, so hiding applies only without one. The API cannot leave them out, so a
  // page may show fewer rows than it holds.
  const hideEnded = !showEnded && !status;
  const batches = hideEnded ? loaded.filter((b) => !isEndedBatch(b)) : loaded;
  const teamName = (id: string) => (teams.data ? teams.data.find((x) => x.id === id)?.name ?? t('common:unknownTeam') : '');
  const mine = memberships.filter((m) => !teams.data?.find((x) => x.id === m.teamId)?.archived);
  const canCreate = mine.length > 0;
  const anyAdmin = mine.some((m) => m.role === 'admin');

  return (
    <Stack gap="4">
      {canCreate && (
        <SectionActions>
          <Button size="sm" onClick={() => setCreating(true)}>
            <LuPlus />
            {anyAdmin ? t('list.new') : t('list.propose')}
          </Button>
        </SectionActions>
      )}
      <FilterBar
        mb="0"
        search={{ value: text, onChange: setText, placeholder: t('filters.text') }}
        activeCount={[teamId, status].filter(Boolean).length + (showEnded ? 1 : 0)}
        onClear={() => update({ team: '', status: '', ended: '' })}
      >
        <FilterSelect label={t('filters.team')} value={teamId} onChange={(v) => update({ team: v })} allLabel={t('filters.all')} options={(teams.data ?? []).map((x) => ({ value: x.id, label: x.name }))} />
        <FilterSelect label={t('filters.status')} value={status} onChange={(v) => update({ status: v })} allLabel={t('filters.all')} options={BATCH_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))} />
        <Switch.Root size="sm" checked={showEnded} onCheckedChange={(e) => update({ ended: e.checked ? '1' : '' })}>
          <Switch.HiddenInput />
          <Switch.Control />
          <Switch.Label>{t('filters.showEnded')}</Switch.Label>
        </Switch.Root>
      </FilterBar>
      {list.isPending && <ListSkeleton />}
      {list.error && <ErrorAlert error={list.error} />}
      {list.data && (
        <BatchTable
          batches={batches} teamName={teamName}
          empty={<EmptyState icon={<LuPackage />} title={t(loaded.length ? 'list.onlyEnded' : 'list.empty')} />}
        />
      )}
      <CursorPager
        page={cursors.length + 1} hasNext={nextCursor !== null} loading={list.isFetching}
        onPrevious={() => setSearch(withCursors(search, cursors.slice(0, -1)))}
        onNext={() => nextCursor && setSearch(withCursors(search, [...cursors, nextCursor]))}
      />
      <CreateBatchModal open={creating} onClose={() => setCreating(false)} teams={mine} defaultTeamId={teamId && mine.some((m) => m.teamId === teamId) ? teamId : undefined} />
    </Stack>
  );
}
