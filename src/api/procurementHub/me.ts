import { useOptionalApi } from '../context';
import { useGetMe } from './generated/endpoints';
import type { Me, MyMembership } from './types';

const NO_MEMBERSHIPS: MyMembership[] = [];

/** How long a /me answer is trusted before it is asked again. */
const ME_STALE_MS = 5 * 60_000;

/** GET /me: memberships and global roles. Never asked when the backend is not configured. */
export function useMe() {
  const configured = !!useOptionalApi('procurementHub');
  const q = useGetMe({ query: { enabled: configured, staleTime: ME_STALE_MS } });
  const me = q.data as Me | undefined;
  return {
    ...q,
    configured,
    me,
    memberships: me?.memberships ?? NO_MEMBERSHIPS,
    isSystemAdmin: me?.isSystemAdmin ?? false,
  };
}
