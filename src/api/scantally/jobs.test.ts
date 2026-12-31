import { ApiError } from '@team6083/ui';
import { describe, expect, it, vi } from 'vitest';
import type { RenewResult } from '../client';
import { createScantallyClient } from './client';
import { getJobs } from './generated/endpoints';
import { fetchClosedJobs } from './jobs';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function setup(answer: (url: URL) => Response, renewal: RenewResult = { status: 'refused' }) {
  const urls: URL[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    return answer(url);
  });
  const onAuthFailure = vi.fn();
  const renew = vi.fn(async () => renewal);
  const onRenewUnreachable = vi.fn();
  createScantallyClient('https://scan.example.org', { getToken: () => 'token', renew, onAuthFailure, onRenewUnreachable, fetchImpl: fetchImpl as unknown as typeof fetch });
  return { urls, renew, onAuthFailure, onRenewUnreachable, fetchImpl };
}

describe('fetchClosedJobs', () => {
  it('asks for closed jobs of the last 90 days and follows every cursor', async () => {
    const { urls } = setup((url) => {
      const cursor = url.searchParams.get('cursor');
      if (!cursor) return json(200, { jobs: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], nextCursor: 'c1' });
      if (cursor === 'c1') return json(200, { jobs: [{ id: 'b', name: 'B again' }], nextCursor: 'c2' });
      return json(200, { jobs: [{ id: 'c', name: 'C' }], nextCursor: null });
    });
    const jobs = await fetchClosedJobs(undefined, new Date('2026-12-25T00:00:00Z'));
    expect(jobs.map((j) => j.name)).toEqual(['A', 'B again', 'C']);
    expect(urls.map((u) => u.searchParams.get('cursor'))).toEqual([null, 'c1', 'c2']);
    expect(urls[0]!.pathname).toBe('/api/v1/jobs');
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ status: 'closed', limit: '200', updatedSince: '2026-09-26T00:00:00.000Z' });
  });

  it('drops a job closed before the window but changed within it', async () => {
    setup(() => json(200, { jobs: [{ id: 'old', closedAt: '2026-09-25T23:59:59Z' }, { id: 'edge', closedAt: '2026-09-26T00:00:00Z' }], nextCursor: null }));
    const jobs = await fetchClosedJobs(undefined, new Date('2026-12-25T00:00:00Z'));
    expect(jobs.map((j) => j.id)).toEqual(['edge']);
  });

  it('stops when a cursor repeats', async () => {
    const { fetchImpl } = setup(() => json(200, { jobs: [], nextCursor: 'same' }));
    await fetchClosedJobs();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('a refused token', () => {
  const refused = () => json(401, { error: { code: 'unauthenticated', message: 'x' } });

  it.each<RenewResult>([{ status: 'refused' }, { status: 'unreachable' }, { status: 'renewed', token: 'new-token' }])('is renewed once (renewal: $status), then fails without starting a sign-in', async (renewal) => {
    const { renew, onAuthFailure, onRenewUnreachable } = setup(refused, renewal);
    const err = await getJobs({ limit: '1' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401 });
    expect(renew).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(onRenewUnreachable).not.toHaveBeenCalled();
  });
});
