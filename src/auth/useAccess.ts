import { ApiError } from '@team6083/ui';
import { useGetMe } from '../api/partbook/generated/endpoints';
import { useMe } from '../api/procurementHub/me';
import { useOptionalApi } from '../api/context';
import { useGetJobs } from '../api/scantally/generated/endpoints';
import type { ServiceName } from '../configSchema';

/** How long a backend's /me answer is trusted before it is asked again. */
const ME_STALE_MS = 5 * 60_000;

/**
 * What one backend says about the signed-in user, from its own GET /me:
 * - granted: the backend can be used; write actions are offered only when it says the user may write;
 * - denied: its /me said `allowed: false` (an older version answers 403 missing_role or forbidden instead): the user
 *   has no access to it, so the sections that show its data hide themselves and the rest of the app keeps working;
 * - error: any other failure (network, 5xx): the section shows the error with a retry.
 * The server stays the authority: a 403 on a write is shown as an error whatever this says.
 */
export type BackendAccess =
  | { status: 'pending' }
  | { status: 'granted'; canWrite: boolean }
  | { status: 'denied' }
  | { status: 'error'; error: unknown; retry: () => void };

/** A 403 that means "this user has no access to this backend". */
export function isNoAccess(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && (err.code === 'missing_role' || err.code === 'forbidden');
}

/** Partbook: its GET /me; maintainers (admins count as maintainers) may write. */
function usePartbookAccess(): BackendAccess {
  const q = useGetMe({ query: { staleTime: ME_STALE_MS } });
  // Only an explicit false denies: the older API has no `allowed` and answers 403 instead.
  if (q.data?.allowed === false) return { status: 'denied' };
  if (q.data) return { status: 'granted', canWrite: q.data.isMaintainer };
  if (q.error) return isNoAccess(q.error) ? { status: 'denied' } : { status: 'error', error: q.error, retry: () => void q.refetch() };
  return { status: 'pending' };
}

/**
 * Procurement-hub: its GET /me. Any allowed member may propose items, so whoever is granted may write; the finer roles
 * (purchaser, receiver, team admin) are in usePurchasingRoles. Its answer has no `allowed`: a user without access gets
 * a 403. A deployment that does not configure this backend denies everyone, and nothing is ever requested from it.
 */
function useProcurementHubAccess(): BackendAccess {
  const q = useMe();
  if (!q.configured) return { status: 'denied' };
  if (q.error && isNoAccess(q.error)) return { status: 'denied' };
  if (q.data) return { status: 'granted', canWrite: true };
  if (q.error) return { status: 'error', error: q.error, retry: () => void q.refetch() };
  return { status: 'pending' };
}

/**
 * ScanTally (read only): it has no /me, so a one-row job list is the probe; a 403 denies. It is not part of
 * useAllBackendAccess, so the probe is sent only where its feature is shown.
 */
function useScantallyAccess(): BackendAccess {
  const configured = !!useOptionalApi('scantally');
  const q = useGetJobs({ limit: '1' }, { query: { enabled: configured, staleTime: ME_STALE_MS } });
  if (!configured) return { status: 'denied' };
  if (q.error && isNoAccess(q.error)) return { status: 'denied' };
  if (q.data) return { status: 'granted', canWrite: false };
  if (q.error) return { status: 'error', error: q.error, retry: () => void q.refetch() };
  return { status: 'pending' };
}

/** A backend the navigation can depend on; ScanTally only serves one action inside a page. */
export type NavService = Exclude<ServiceName, 'scantally'>;

/** Access to every backend with pages, for the navigation. The list of services is fixed, so the hooks run in a stable order. */
export function useAllBackendAccess(): Record<NavService, BackendAccess> {
  return { partbook: ACCESS_HOOKS.partbook(), procurementHub: ACCESS_HOOKS.procurementHub() };
}

/**
 * One access hook per backend, each reading that backend's own /me. A new backend adds its hook here; every section,
 * the navigation and the write actions go through `useBackendAccess`.
 */
const ACCESS_HOOKS: Record<ServiceName, () => BackendAccess> = {
  partbook: usePartbookAccess,
  procurementHub: useProcurementHubAccess,
  scantally: useScantallyAccess,
};

/** Access to one backend. `service` must not change between renders of the same component. */
export function useBackendAccess(service: ServiceName): BackendAccess {
  return ACCESS_HOOKS[service]();
}

/** Whether write actions of that backend's sections are offered to the user. */
export function useCanWrite(service: ServiceName): boolean {
  const access = useBackendAccess(service);
  return access.status === 'granted' && access.canWrite;
}
