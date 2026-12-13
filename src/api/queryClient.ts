import { QueryClient } from '@tanstack/react-query';

/**
 * The app's query client. Writes do not refetch everything: each one puts the response into the cache and
 * invalidates the lists that show the record (src/api/partbook/mutations.ts).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
}
