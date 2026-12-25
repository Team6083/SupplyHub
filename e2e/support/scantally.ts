/*
 * ScanTally as the browser sees it: the requests of its external API (/api/v1) are answered here, with the shapes of
 * that API. There is no server behind the configured origin, and nothing reaches it.
 */
import type { BrowserContext } from '@playwright/test';
import { SCANTALLY_URL } from './env';

export interface StubLine {
  lineType: 'sku' | 'unknown' | 'barcode';
  sku?: string;
  displayName?: string;
  location?: string;
  barcode: string;
  quantity: number;
}

export interface StubJob {
  id: string;
  name: string;
  /** Days before now that the job was closed. */
  closedDaysAgo: number;
  lines: StubLine[];
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

function jobDto(j: StubJob) {
  const at = daysAgo(j.closedDaysAgo);
  return {
    id: j.id, name: j.name, description: null, status: 'closed', normalizeUpcEan: true, skuResolution: true,
    locationSwitching: j.lines.some((l) => l.location), duplicateWarning: false, quantityInput: true, archived: false,
    createdAt: at, updatedAt: at, closedAt: at,
  };
}

function summaryLine(l: StubLine, i: number) {
  return {
    lineKey: `${l.lineType}:${l.sku ?? l.barcode}:${i}`, lineType: l.lineType, location: l.location ?? null, sku: l.sku ?? null,
    displayName: l.displayName ?? '', quantity: l.quantity, unknownReason: l.lineType === 'unknown' ? 'unmapped' : null,
    barcodes: [{
      barcode: l.barcode, source: l.sku ? 'sku_ref' : null, ruleId: null, convertedCode: l.barcode, multiplier: 1,
      effectiveQuantity: l.quantity, warnings: [],
    }],
  };
}

export interface ScanTallyStub {
  /** Every request answered: path with query, and whether it carried a bearer token. */
  requests: { path: string; authorized: boolean }[];
}

/**
 * Serves the given closed jobs in this browser context. The job list is served in two pages, in the API's order
 * (updatedAt ascending), so a client that does not follow the cursor misses the newest job.
 */
export async function serveScanTally(context: BrowserContext, jobs: StubJob[]): Promise<ScanTallyStub> {
  const stub: ScanTallyStub = { requests: [] };
  const sorted = [...jobs].sort((a, b) => b.closedDaysAgo - a.closedDaysAgo);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-request-id', 'access-control-allow-methods': 'GET' };
  await context.route(`${SCANTALLY_URL}/api/v1/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    stub.requests.push({ path: `${url.pathname}${url.search}`, authorized: /^Bearer .+/.test((await request.headerValue('authorization')) ?? '') });
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    const notFound = () => json({ error: { code: 'not_found', message: 'Job not found' } }, 404);

    if (url.pathname === '/api/v1/jobs') {
      const half = Math.floor(sorted.length / 2);
      const second = url.searchParams.get('cursor') === 'page2';
      const page = half === 0 ? sorted : second ? sorted.slice(half) : sorted.slice(0, half);
      return json({ jobs: page.map(jobDto), nextCursor: half === 0 || second ? null : 'page2' });
    }
    const [, id, summary] = /^\/api\/v1\/jobs\/([^/]+)(\/summary)?$/.exec(url.pathname) ?? [];
    const job = jobs.find((j) => j.id === id);
    if (!job) return notFound();
    return json(summary ? { frozen: true, lines: job.lines.map(summaryLine) } : { job: jobDto(job) });
  });
  return stub;
}
