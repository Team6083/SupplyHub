import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useHubApi } from './useHubApi';
import { keys } from './keys';
import type { Page, PatchMemberRequest, Role, TeamMember, User } from './types';
import { useHubMutation } from './useHubMutation';
import { writeVersioned } from '../versioned';
import { memberKey } from './recordKeys';

export function useMembers(teamId: string | undefined, enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.members(teamId),
    enabled: !!teamId && enabled,
    queryFn: async ({ signal }) => (await api.get<Page<TeamMember>>(`/teams/${teamId}/members`, { signal })).items,
  });
}

/** For Load latest: the membership as it is now (`member` undefined when it is gone), or undefined when the list cannot be read. */
export function useReloadMember(teamId: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return (userId: string) =>
    qc
      .fetchQuery({ queryKey: keys.members(teamId), queryFn: async () => (await api.get<Page<TeamMember>>(`/teams/${teamId}/members`)).items, staleTime: 0 })
      .then((list) => ({ member: list.find((m) => m.userId === userId) }))
      .catch(() => undefined);
}

// Member PATCH/DELETE require If-Match with the membership version from the members list.
export function useAddMember(teamId: string) {
  const api = useHubApi();
  return useHubMutation<{ userId: string; role: Role }, TeamMember>({
    mutationFn: (body) => api.post<TeamMember>(`/teams/${teamId}/members`, body),
  });
}

export function usePatchMember(teamId: string) {
  const api = useHubApi();
  return useHubMutation<{ member: TeamMember; patch: PatchMemberRequest }, TeamMember>({
    mutationFn: ({ member, patch }) =>
      writeVersioned(memberKey(teamId, member.userId), member.version, (headers) =>
        api.patch<TeamMember>(`/teams/${teamId}/members/${member.userId}`, patch, { headers }),
      ),
  });
}

export function useRemoveMember(teamId: string) {
  const api = useHubApi();
  return useHubMutation<TeamMember, void>({
    mutationFn: (member) =>
      writeVersioned(memberKey(teamId, member.userId), member.version, (headers) =>
        api.delete<void>(`/teams/${teamId}/members/${member.userId}`, { headers }),
      ),
  });
}

export function useUserSearch(q: string) {
  const api = useHubApi();
  const term = q.trim();
  return useQuery({
    queryKey: keys.userSearch(term),
    enabled: term.length >= 2,
    queryFn: async ({ signal }) => (await api.get<Page<User>>('/users', { query: { q: term }, signal })).items,
  });
}

/** Users whose role snapshot has the role: candidates for batch purchaser assignment (never used for authorization). */
export function useRoleHolders(role: 'purchaser' | 'receiver', enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.roleHolders(role),
    enabled,
    queryFn: async ({ signal }) => (await api.get<Page<User>>('/users', { query: { role }, signal })).items,
  });
}
