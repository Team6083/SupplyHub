import { Badge, Button, Dialog, HStack, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { PersonAvatar } from '../components/PersonAvatar';
import { DataTable, EmptyState, Tooltip, type DataColumn, type RowAction } from '@team6083/ui';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LuFolderTree, LuLock, LuPlus, LuShieldCheck, LuUndo2, LuUserMinus, LuUserX, LuUsers } from 'react-icons/lu';
import { z } from 'zod';
import { useMe } from '../api/procurementHub/me';
import { useAddMember, useMembers, usePatchMember, useReloadMember, useRemoveMember } from '../api/procurementHub/members';
import { memberKey } from '../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../api/useLoadLatest';
import { unlockConflict } from '../api/versioned';
import type { PatchMemberRequest, Team, TeamMember } from '../api/procurementHub/types';
import { ErrorAlert } from '../components/ErrorAlert';
import { Forbidden, ListSkeleton } from '../components/PageStates';
import { ReasonModal } from '../components/ReasonModal';
import { SectionActions } from '../components/SectionLayout';
import { UserSearchSelect } from '../components/UserSearchSelect';
import { AppDialog, DialogFooter } from '../components/ui/dialog';
import { requiredText, useFieldError } from '../components/ui/form';
import { SelectField } from '../components/ui/select';
import { personName } from '../features/people';
import { RoleCell } from '../features/teams/RoleBadges';
import { useTeamCtx } from '../features/teams/TeamContext';
import { canClearManualRole, canRemoveMember, canUseSsoSubgroup, subgroupSource } from '../features/teams/roles';

const ROLES = ['member', 'admin'] as const;

const addSchema = z.object({ userId: requiredText(), role: z.enum(ROLES) });

function AddMemberForm({ team, existing, onClose }: { team: Team; existing: string[]; onClose: () => void }) {
  const { t } = useTranslation('teams');
  const add = useAddMember(team.id);
  const form = useForm({ resolver: zodResolver(addSchema), defaultValues: { userId: '', role: 'member' as const } });
  const fieldError = useFieldError();
  const submit = form.handleSubmit((v) => add.mutate(v, { onSuccess: onClose }));
  return (
    <>
      <Dialog.Body>
        <form id="add-member-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            <Controller control={form.control} name="userId" render={({ field }) => (
              <UserSearchSelect
                inDialog required label={t('members.user')} value={field.value || null} onChange={(v) => field.onChange(v ?? '')}
                excludeIds={existing} error={fieldError(form.formState.errors.userId)}
              />
            )} />
            <Controller control={form.control} name="role" render={({ field }) => (
              <SelectField
                label={t('members.role')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
                options={ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))}
              />
            )} />
            <ErrorAlert error={add.error} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="add-member-form" loading={add.isPending}>{t('members.addButton')}</Button>
      </DialogFooter>
    </>
  );
}

type Editing = { member: TeamMember; field: 'manualRole' | 'defaultSubgroupId' };

/** One select in a dialog: a member's manual role or default subgroup. */
function MemberFieldForm({ team, editing, onClose }: { team: Team; editing: Editing; onClose: () => void }) {
  const { t } = useTranslation('teams');
  const patch = usePatchMember(team.id);
  const { field } = editing;
  const initial = (m: TeamMember) => (field === 'manualRole' ? m.manualRole || 'member' : m.defaultSubgroupId || '');
  // The row the dialog was opened from, or what Load latest brought: its version is sent.
  const [member, setMember] = useState(editing.member);
  const [value, setValue] = useState<string>(initial(member));
  const key = memberKey(team.id, member.userId);
  const reload = useReloadMember(team.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    key,
    () => reload(member.userId),
    ({ member: latest }) => {
      if (!latest) return onClose(); // removed meanwhile
      setMember(latest);
      setValue(initial(latest));
    },
    patch.reset,
  );
  useUnlockOnLeave(key);
  const options = field === 'manualRole'
    ? ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))
    : team.subgroups.filter((g) => g.active || g.id === member.defaultSubgroupId).map((g) => ({ value: g.id, label: g.name }));
  const fromSso = field === 'defaultSubgroupId' && subgroupSource(member) === 'sso';
  const submit = () => patch.mutate(
    { member, patch: field === 'manualRole' ? { manualRole: value as (typeof ROLES)[number] } : { defaultSubgroupId: value } },
    { onSuccess: onClose },
  );
  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          <Text>{personName(member)}</Text>
          <SelectField
            label={t(field === 'manualRole' ? 'members.manualRole' : 'members.defaultSubgroup')} value={value} onChange={setValue}
            placeholder={field === 'defaultSubgroupId' ? t('members.noDefault') : undefined} options={options}
          />
          {fromSso && <Text color="fg.muted" textStyle="sm">{t('ssoSubgroupHint')}</Text>}
          <ErrorAlert error={patch.error} locked={locked} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
        </Stack>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" loading={patch.isPending} disabled={locked} onClick={submit}>{t('common:actions.save')}</Button>
      </DialogFooter>
    </>
  );
}

/**
 * The team's members (one table for everyone): members read it and set their own default subgroup; team admins also
 * add members, set or clear manual roles and remove manual memberships (/teams/:slug/settings/members).
 */
export function TeamMembersPage() {
  const { t } = useTranslation('teams');
  const { teamId, full, isMember, canAdmin } = useTeamCtx();
  const { me } = useMe();
  const members = useMembers(teamId, isMember);
  const patch = usePatchMember(teamId);
  const remove = useRemoveMember(teamId);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [toRemove, setToRemove] = useState<TeamMember | null>(null);
  const reload = useReloadMember(teamId);
  // The removal dialog's member, and the member of the last change made straight from a row.
  const removeKey = memberKey(teamId, toRemove?.userId ?? '');
  const removal = useLoadLatest(
    removeKey,
    () => reload(toRemove?.userId ?? ''),
    ({ member }) => setToRemove(member && canRemoveMember(member) ? member : null),
    remove.reset,
  );
  const actedId = patch.variables?.member.userId ?? '';
  const row = useLoadLatest(memberKey(teamId, actedId), () => reload(actedId), () => undefined, patch.reset);
  // Leaving the page releases the locks of changes made straight from rows.
  const acted = useRef(new Set<string>());
  useEffect(() => {
    const keys = acted.current;
    return () => keys.forEach(unlockConflict);
  }, []);
  const change = (member: TeamMember, body: PatchMemberRequest) => {
    acted.current.add(memberKey(teamId, member.userId));
    patch.mutate({ member, patch: body });
  };
  if (!full || !isMember) return <Forbidden />;
  const writable = !full.archived;
  const subgroupName = (id: string) => full.subgroups.find((g) => g.id === id)?.name;

  const columns: DataColumn<TeamMember>[] = [
    {
      key: 'user', header: t('members.user'), priority: 'primary',
      cell: (m) => (
        <PersonAvatar showName name={personName(m)} tip={m.email} />
      ),
    },
    { key: 'role', header: t('members.effective'), cell: (m) => <RoleCell sources={m} effective={m.effectiveRole} /> },
    ...(canAdmin ? [{ key: 'manual', header: t('members.manualRole'), priority: 'secondary' as const, cell: (m: TeamMember) => (m.manualRole ? t(`role.${m.manualRole}`) : t('members.noManual')) }] : []),
    {
      key: 'subgroup', header: t('members.defaultSubgroup'),
      cell: (m) => (
        <HStack gap="2" wrap="wrap">
          <Text as="span">{(m.effectiveSubgroupId && subgroupName(m.effectiveSubgroupId)) || t('members.noDefault')}</Text>
          {subgroupSource(m) === 'sso' && (
            <Tooltip content={t('ssoSubgroupHint')}>
              <Badge variant="outline" tabIndex={0}><LuLock aria-hidden />{t('ssoBadge')}</Badge>
            </Tooltip>
          )}
        </HStack>
      ),
    },
  ];
  const rowActions = (m: TeamMember): RowAction[] => {
    if (!writable) return [];
    const out: RowAction[] = [];
    if (canAdmin) out.push({ value: 'role', icon: <LuShieldCheck />, label: t('members.setManual'), onSelect: () => setEditing({ member: m, field: 'manualRole' }) });
    if (canAdmin || m.userId === me?.id) out.push({ value: 'subgroup', icon: <LuFolderTree />, label: t('members.setDefault'), onSelect: () => setEditing({ member: m, field: 'defaultSubgroupId' }) });
    // While this member's change from a row is in conflict, only Load latest in the alert goes on.
    const conflicted = row.locked && m.userId === actedId;
    if (!conflicted && (canAdmin || m.userId === me?.id) && canUseSsoSubgroup(m)) out.push({ value: 'sso-subgroup', icon: <LuUndo2 />, label: t('members.useSsoDefault'), onSelect: () => change(m, { defaultSubgroupId: '' }) });
    if (!conflicted && canAdmin && canClearManualRole(m)) out.push({ value: 'clear', icon: <LuUserX />, label: t('members.clearManual'), onSelect: () => change(m, { manualRole: null }) });
    if (canAdmin && canRemoveMember(m)) out.push({ value: 'remove', icon: <LuUserMinus />, label: t('members.remove'), danger: true, onSelect: () => { remove.reset(); setToRemove(m); } });
    return out;
  };

  return (
    <Stack gap="4">
      {canAdmin && writable && (
        <SectionActions><Button size="sm" onClick={() => setAdding(true)}><LuPlus />{t('members.add')}</Button></SectionActions>
      )}
      <ErrorAlert error={patch.error} locked={row.locked} onLoadLatest={() => void row.loadLatest()} loadingLatest={row.loading} />
      {members.isPending && <ListSkeleton />}
      {members.error && <ErrorAlert error={members.error} />}
      {members.data && (
        <DataTable
          aria-label={t('tabs.members')} rows={members.data} columns={columns} getRowId={(m) => m.userId} rowActions={rowActions}
          empty={<EmptyState icon={<LuUsers />} title={t('members.empty')} />}
        />
      )}
      <AppDialog open={adding} onClose={() => setAdding(false)} title={t('members.add')}>
        <AddMemberForm team={full} existing={(members.data ?? []).map((m) => m.userId)} onClose={() => setAdding(false)} />
      </AppDialog>
      <AppDialog open={!!editing} onClose={() => setEditing(null)} title={editing ? t(editing.field === 'manualRole' ? 'members.setManual' : 'members.setDefault') : ''} size="sm">
        {editing && <MemberFieldForm team={full} editing={editing} onClose={() => setEditing(null)} />}
      </AppDialog>
      <ReasonModal
        open={!!toRemove} danger title={t('members.removeTitle')} confirmLabel={t('members.remove')}
        body={<>{t('members.removeConfirm', { name: toRemove ? personName(toRemove) : '' })}<Text as="span" display="block" mt="2" color="fg.muted">{t('members.removeNote')}</Text></>}
        loading={remove.isPending} error={remove.error} onClose={() => { unlockConflict(removeKey); setToRemove(null); }}
        locked={removal.locked} onLoadLatest={() => void removal.loadLatest()} loadingLatest={removal.loading}
        onConfirm={() => toRemove && remove.mutate(toRemove, { onSuccess: () => setToRemove(null) })}
      />
    </Stack>
  );
}
