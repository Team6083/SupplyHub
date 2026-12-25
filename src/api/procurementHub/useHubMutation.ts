import { useQueryClient } from '@tanstack/react-query';
import { useGuardedMutation } from '../useGuardedMutation';
import { isVersionConflict } from '../versioned';
import { invalidateHub } from './cache';

interface Options<TVars, TData> {
  mutationFn: (vars: TVars) => Promise<TData>;
  /** May return a promise: the mutation (and mutateAsync) settles only after it. */
  onSuccess?: (data: TData, vars: TVars) => unknown;
}

/**
 * useGuardedMutation for every write of this backend: after a successful write, and after a version conflict (what
 * is on screen is stale), its queries are refetched. Forms keep their input and the version they were opened with
 * until Load latest (useLoadLatest); nothing is resent automatically.
 */
export function useHubMutation<TVars, TData = unknown>(o: Options<TVars, TData>) {
  const qc = useQueryClient();
  return useGuardedMutation<TVars, TData>({
    mutationFn: async (vars) => {
      try {
        return await o.mutationFn(vars);
      } catch (err) {
        if (isVersionConflict(err)) void invalidateHub(qc);
        throw err;
      }
    },
    onSuccess: (data, vars) => {
      void invalidateHub(qc);
      return o.onSuccess?.(data, vars);
    },
  });
}
