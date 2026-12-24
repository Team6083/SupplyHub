import { useQueries } from '@tanstack/react-query';
import { getGetExternalSourceQueryOptions } from '../../api/partbook/generated/endpoints';
import type { ManagedBy } from '../../api/partbook/generated/model';
import { githubFile, githubSource, type GithubFile } from '../../lib/githubSource';
import { sourceFileUrl } from '../../lib/sourceFileUrl';

/** Where a change to a managed record can be suggested: its file in a GitHub repository. */
export interface SuggestTarget {
  managedBy: ManagedBy;
  file: GithubFile;
  /** The file's page on the source's site. */
  fileUrl: string;
  /** The source's ref has a slash, so it could also be a folder of the repository. */
  subfolderPossible: boolean;
}

/**
 * Looks up the targets of records: a function from a record's `managedBy` to its target, undefined for a record managed
 * here, one whose source is not on GitHub, and while the source is not known.
 */
export function useSuggestTargets(records: readonly (ManagedBy | null | undefined)[]) {
  const names = [...new Set(records.flatMap((m) => (m ? [m.source] : [])))];
  const sources = useQueries({
    // The generated client does not encode path parameters.
    queries: names.map((name) => getGetExternalSourceQueryOptions(encodeURIComponent(name), { query: { staleTime: 5 * 60_000 } })),
  });
  return (managedBy: ManagedBy | null | undefined): SuggestTarget | undefined => {
    if (!managedBy) return undefined;
    const url = sources[names.indexOf(managedBy.source)]?.data?.url;
    const github = githubSource(url);
    const file = github ? githubFile(github, managedBy.path) : undefined;
    const fileUrl = sourceFileUrl(url, managedBy.path);
    if (!github || !file || !fileUrl) return undefined;
    return { managedBy, file, fileUrl, subfolderPossible: github.ref.includes('/') };
  };
}
