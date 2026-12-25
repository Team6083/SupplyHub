import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useHubApi } from './useHubApi';
import { keys } from './keys';
import type { CreateRoleMappingRequest, Page, RoleMappingRequest, RoleMapping } from './types';
import { useHubMutation } from './useHubMutation';
import { writeVersioned } from '../versioned';
import { roleMappingKey } from './recordKeys';

export function useRoleMappings(enabled: boolean) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.roleMappings,
    enabled,
    queryFn: async ({ signal }) => (await api.get<Page<RoleMapping>>('/admin/role-mappings', { signal })).items,
  });
}

/** For Load latest: the rule as it is now (`rule` undefined when it is gone), or undefined when the list cannot be read. */
export function useReloadRoleMapping() {
  const api = useHubApi();
  const qc = useQueryClient();
  return (id: string) =>
    qc
      .fetchQuery({ queryKey: keys.roleMappings, queryFn: async () => (await api.get<Page<RoleMapping>>('/admin/role-mappings')).items, staleTime: 0 })
      .then((list) => ({ rule: list.find((r) => r.id === id) }))
      .catch(() => undefined);
}

// Rules are versioned: PUT/DELETE send If-Match from the rule's `version` (the list is refetched on success and on conflict).
export function useCreateRoleMapping() {
  const api = useHubApi();
  return useHubMutation<CreateRoleMappingRequest, RoleMapping>({
    mutationFn: (body) => api.post<RoleMapping>('/admin/role-mappings', body),
  });
}

export function usePutRoleMapping() {
  const api = useHubApi();
  return useHubMutation<{ rule: RoleMapping; body: RoleMappingRequest }, RoleMapping>({
    mutationFn: ({ rule, body }) =>
      writeVersioned(roleMappingKey(rule.id), rule.version, (headers) => api.put<RoleMapping>(`/admin/role-mappings/${rule.id}`, body, { headers })),
  });
}

export function useDeleteRoleMapping() {
  const api = useHubApi();
  return useHubMutation<RoleMapping, void>({
    mutationFn: (rule) => writeVersioned(roleMappingKey(rule.id), rule.version, (headers) => api.delete<void>(`/admin/role-mappings/${rule.id}`, { headers })),
  });
}
