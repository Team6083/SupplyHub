import { useQueryClient } from '@tanstack/react-query';
import { useGuardedMutation } from '../useGuardedMutation';
import { invalidateHub } from './cache';

interface Options<TVars, TData> {
  mutationFn: (vars: TVars) => Promise<TData>;
  /** May return a promise: the mutation (and mutateAsync) settles only after it. */
  onSuccess?: (data: TData, vars: TVars) => unknown;
}

/**
 * useGuardedMutation for every write of this backend: after every write, failed ones included, its queries are
 * refetched (a failure can mean what is on screen is stale, and a write of several requests may have half happened).
 * Forms keep their input and the version they were opened with until Load latest (useLoadLatest); nothing is resent
 * automatically.
 */
export function useHubMutation<TVars, TData = unknown>(o: Options<TVars, TData>) {
  const qc = useQueryClient();
  return useGuardedMutation<TVars, TData>({
    mutationFn: async (vars) => {
      try {
        return await o.mutationFn(vars);
      } catch (err) {
        void invalidateHub(qc);
        throw err;
      }
    },
    onSuccess: (data, vars) => {
      void invalidateHub(qc);
      return o.onSuccess?.(data, vars);
    },
  });
}
