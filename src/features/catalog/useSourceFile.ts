import { useQuery } from '@tanstack/react-query';

/**
 * The text of a file of an external source, read from a public host: not the API client, so no token, cookie or
 * referrer goes with it. Kept only while the dialog that asked is open.
 */
export function useSourceFile(rawUrl: string) {
  return useQuery({
    queryKey: ['sourceFile', rawUrl],
    queryFn: async ({ signal }) => {
      const res = await fetch(rawUrl, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Exactly the file's bytes: a BOM stays, and anything that is not UTF-8 is an error rather than replaced.
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await res.arrayBuffer());
    },
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
