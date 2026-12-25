import { ApiError } from '@team6083/ui';
import { useOptionalApi } from '../context';
import { useGetMe } from './generated/endpoints';
import type { Me, MyMembership } from './types';

const NO_MEMBERSHIPS: MyMembership[] = [];

/** How long a /me answer is trusted before it is asked again. */
const ME_STALE_MS = 5 * 60_000;

/**
 * The backend answered and refused (4xx). Many parts of a page use /me: asking again each time one mounts would put
 * all of them back to pending, so after a refusal only a Retry asks again. A passing failure (network, 5xx) is asked
 * again by the next page that opens.
 */
const isRefusal = (err: unknown) => err instanceof ApiError && err.status < 500;

/** GET /me: memberships and global roles. Never asked when the backend is not configured. */
export function useMe() {
  const configured = !!useOptionalApi('procurementHub');
  const q = useGetMe({ query: { enabled: configured, staleTime: ME_STALE_MS, retryOnMount: (query) => !isRefusal(query.state.error) } });
  const me = q.data as Me | undefined;
  return {
    ...q,
    configured,
    me,
    memberships: me?.memberships ?? NO_MEMBERSHIPS,
    isSystemAdmin: me?.isSystemAdmin ?? false,
  };
}
