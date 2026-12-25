import { Badge, Button, Card, HStack, Stack, Text } from '@chakra-ui/react';
import { useState } from 'react';
import { EmptyState, FactList, TitleBar } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { LuPackage, LuPlus } from 'react-icons/lu';
import { useCursorStack } from '../api/cursorPager';
import { useBatchPage } from '../api/procurementHub/batches';
import { useMe } from '../api/procurementHub/me';
import { CursorPager } from '../components/CursorPager';
import { ErrorAlert } from '../components/ErrorAlert';
import { ListSkeleton } from '../components/PageStates';
import { BatchTable } from '../features/batches/BatchTable';
import { CreateBatchModal } from '../features/batches/CreateBatchModal';
import { useTeamCtx } from '../features/teams/TeamContext';

export function TeamOverview() {
  const { t } = useTranslation('teams');
  const { t: tb } = useTranslation('batches');
  const { team, full } = useTeamCtx();
  const { memberships } = useMe();
  const membership = memberships.find((m) => m.teamId === team.id);
  const pager = useCursorStack(team.id);
  const list = useBatchPage({ teamId: team.id }, pager.cursors.at(-1));
  const batches = list.data?.items ?? [];
  const nextCursor = list.data?.nextCursor ?? null;
  const [creating, setCreating] = useState(false);
  const active = full?.subgroups.filter((g) => g.active) ?? [];
  return (
    <Stack gap="6">
      {team.description ? <Text whiteSpace="pre-wrap">{team.description}</Text> : <Text color="fg.muted">{t('team.noDescription')}</Text>}
      {full && (
        <Card.Root size="sm">
          <Card.Body>
            <FactList
              items={[
                { label: t('general.visibility'), value: t(`team.visibility.${full.visibility}`) },
                { label: t('general.locale'), value: t(`common:language.${full.locale}`) },
                {
                  label: t('team.subgroups'),
                  value: active.length === 0 ? (
                    <Text color="fg.muted">{t('team.noSubgroups')}</Text>
                  ) : (
                    <HStack wrap="wrap" gap="2" my={1}>
                      {active.map((g) => <Badge key={g.id} variant="surface">{g.name}</Badge>)}
                    </HStack>
                  ),
                },
              ]}
            />
          </Card.Body>
        </Card.Root>
      )}
      <Stack gap="2">
        <TitleBar level={2} title={t('common:pages.batches')} end={
            membership && !team.archived && (
              <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
                <LuPlus />
                {membership.role === 'admin' ? tb('list.new') : tb('list.propose')}
              </Button>
            )
          } />
        {list.isPending && <ListSkeleton />}
        {list.error && <ErrorAlert error={list.error} />}
        {list.data && <BatchTable batches={batches} empty={<EmptyState icon={<LuPackage />} title={tb('list.empty')} />} />}
        <CursorPager page={pager.page} hasNext={nextCursor !== null} loading={list.isFetching} onPrevious={pager.previous} onNext={() => nextCursor && pager.next(nextCursor)} />
      </Stack>
      {membership && <CreateBatchModal open={creating} onClose={() => setCreating(false)} teams={[membership]} />}
    </Stack>
  );
}
