import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { isVersionConflict } from './versioned';

interface Options<TVars, TData> {
  mutationFn: (vars: TVars) => Promise<TData>;
  /** May return a promise: the mutation (and mutateAsync) settles only after it. */
  onSuccess?: (data: TData, vars: TVars) => unknown;
  /** The queries that show what the write changed: refetched when the write turns out to be stale. */
  conflictKeys?: (vars: TVars) => QueryKey[];
}

/**
 * useMutation for every write in the app. Each write updates the cache itself from its response (and invalidates
 * the lists that show the record, see src/api/partbook/mutations.ts). A version conflict means what is on screen is
 * stale: the records named by `conflictKeys` are refetched, while the form keeps the user's input and shows the
 * conflict; nothing is ever resent automatically.
 */
export function useGuardedMutation<TVars, TData = unknown>(o: Options<TVars, TData>) {
  const qc = useQueryClient();
  return useMutation<TData, Error, TVars>({
    mutationFn: o.mutationFn,
    onSuccess: o.onSuccess,
    onError: (err, vars) => {
      if (!isVersionConflict(err)) return;
      for (const queryKey of o.conflictKeys?.(vars) ?? []) void qc.invalidateQueries({ queryKey });
    },
  });
}
