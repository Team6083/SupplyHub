import type { Query, QueryClient } from '@tanstack/react-query';

/**
 * Matches the list queries of one collection, whatever their parameters (filters, page). orval's keys are
 * `['/partbook/parts', params]`; a record's own key is `['/partbook/parts/<id>']`, which is not a list.
 */
export const listsOf = (path: string) => ({
  predicate: (q: Query) => q.queryKey[0] === path,
});

/** Marks the lists of these collections stale so the ones on screen refetch and the others refetch when opened. */
export function invalidateLists(qc: QueryClient, ...paths: string[]): Promise<unknown> {
  return Promise.all(paths.map((p) => qc.invalidateQueries(listsOf(p))));
}

/** The status filter of a part's manufacturer and supplier part lists: all of them, so the toggle can hide the inactive ones. */
export const ALL_STATUSES = { status: 'all' } as const;
