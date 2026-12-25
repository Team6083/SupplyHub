import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Requests } from './client';
import { useHubApi } from './useHubApi';
import { keys } from './keys';
import type { Page, Team, TeamSummary } from './types';
import { writeVersioned } from '../versioned';
import { teamKey } from './recordKeys';
import { useHubMutation } from './useHubMutation';

export function useTeams() {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.teams,
    queryFn: async ({ signal }) => (await api.get<Page<TeamSummary>>('/teams', { signal })).items,
  });
}

/** GET /teams/{id}: the full Team (with `version`) for members and system admins, a summary for everyone else. */
export function useTeam(id: string | undefined) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.team(id),
    enabled: !!id,
    queryFn: ({ signal }) => api.get<Team | TeamSummary>(`/teams/${id}`, { signal }),
  });
}

/** For Load latest: the team as it is now, or undefined when it cannot be read (the lock then stays). */
export function useReloadTeam(id: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return () => qc.fetchQuery({ queryKey: keys.team(id), queryFn: () => api.get<Team>(`/teams/${id}`), staleTime: 0 }).catch(() => undefined);
}

/** A write on a team (or its subgroups); `version` is the team's version in the data the user acted on. */
export function useTeamMutation<TVars>(teamId: string, call: (api: Requests, vars: TVars, headers: Record<string, string>) => Promise<Team>) {
  const api = useHubApi();
  const qc = useQueryClient();
  return useHubMutation<TVars & { version: number }, Team>({
    mutationFn: async ({ version, ...vars }) => {
      const team = await writeVersioned(teamKey(teamId), version, (headers) => call(api, vars as TVars, headers));
      qc.setQueryData(keys.team(teamId), team);
      return team;
    },
  });
}
