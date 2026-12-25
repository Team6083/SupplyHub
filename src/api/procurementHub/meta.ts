import { useQuery } from '@tanstack/react-query';
import { useHubApi } from './useHubApi';
import { keys } from './keys';
import type { components } from './schema';

export type Meta = components['schemas']['Meta'];

/** GET /api/v1/meta, fetched once per page load. */
export function useMeta() {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.meta,
    queryFn: ({ signal }) => api.get<Meta>('/meta', { signal }),
    staleTime: Infinity,
  });
}

/** The base currency, or '' until /meta has loaded (amounts show unformatted meanwhile; never a guessed currency). */
export function useBaseCurrency(): string {
  return useMeta().data?.baseCurrency ?? '';
}
