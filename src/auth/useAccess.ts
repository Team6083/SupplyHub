import { ApiError } from '@team6083/ui';
import { useGetMe } from '../api/partbook/generated/endpoints';
import type { Me } from '../api/partbook/generated/model';

/** How long a backend's /me answer is trusted before it is asked again. */
const ME_STALE_MS = 5 * 60_000;

/**
 * What one backend says about the signed-in user, from its own GET /me:
 * - granted: the section is available; write actions are offered only to maintainers (admins count as maintainers);
 * - denied: the backend answered 403 (missing_role or forbidden): the user has no access to that backend, the rest of
 *   the app still works;
 * - error: any other failure (network, 5xx): the section shows an error with a retry.
 * The server stays the authority: a 403 on a write is shown as an error whatever this says.
 */
export type BackendAccess =
  | { status: 'pending' }
  | { status: 'granted'; me: Me; canWrite: boolean }
  | { status: 'denied' }
  | { status: 'error'; error: unknown; retry: () => void };

/** A 403 that means "this user has no access to this backend". */
export function isNoAccess(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && (err.code === 'missing_role' || err.code === 'forbidden');
}

/** Access to partbook (the part catalog), from partbook's GET /me. */
export function usePartbookAccess(): BackendAccess {
  const q = useGetMe({ query: { staleTime: ME_STALE_MS } });
  if (q.data) return { status: 'granted', me: q.data, canWrite: q.data.isMaintainer };
  if (q.error) return isNoAccess(q.error) ? { status: 'denied' } : { status: 'error', error: q.error, retry: () => void q.refetch() };
  return { status: 'pending' };
}
