import { useQuery } from '@tanstack/react-query';
import { getJobs, getJobsIdSummary } from './generated/endpoints';
import type { Job } from './generated/model';

/** How far back a finished job is still offered. */
export const JOB_WINDOW_DAYS = 90;
const PAGE_LIMIT = '200';

/**
 * The jobs closed within the window. The API orders them oldest change first and pages them, so every cursor is
 * followed before anything is shown (the caller sorts).
 */
export async function fetchClosedJobs(signal?: AbortSignal, now = new Date()): Promise<Job[]> {
  const since = now.getTime() - JOB_WINDOW_DAYS * 24 * 60 * 60_000;
  const updatedSince = new Date(since).toISOString();
  const jobs = new Map<string, Job>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    if (cursor) seen.add(cursor);
    const page = await getJobs({ status: 'closed', updatedSince, limit: PAGE_LIMIT, ...(cursor && { cursor }) }, { signal });
    // A job that changes while we page can come twice; the later answer wins.
    for (const job of page.jobs) jobs.set(job.id, job);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && !seen.has(cursor));
  // updatedSince also lets through a job closed long ago and changed since.
  return [...jobs.values()].filter((job) => !job.closedAt || Date.parse(job.closedAt) >= since);
}

export function useClosedJobs() {
  return useQuery({ queryKey: ['/scantally/jobs', 'closed'], staleTime: 0, queryFn: ({ signal }) => fetchClosedJobs(signal) });
}

/** GET /jobs/{id}/summary, asked again on every pick (a closed job's result can be corrected and frozen again). */
export function useJobSummary(id: string) {
  return useQuery({ queryKey: ['/scantally/jobs', id, 'summary'], staleTime: 0, queryFn: ({ signal }) => getJobsIdSummary(id, { signal }) });
}
