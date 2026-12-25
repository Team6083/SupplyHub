/*
 * ScanTally as the browser sees it: the requests of its external API (/api/v1) are answered here, with the shapes of
 * that API. There is no server behind the configured origin, and nothing reaches it.
 */
import type { BrowserContext } from '@playwright/test';
import { SCANTALLY_URL } from './env';

export interface StubLine {
  lineType: 'sku' | 'unknown' | 'barcode';
  sku?: string;
  /** Only SKU lines have a name; left out when none is known. */
  displayName?: string;
  location?: string;
  barcode: string;
  /** A whole number; with moreBarcodes, what `barcode` itself contributed. */
  quantity: number;
  /** Further barcodes on the same line, with what each contributed. */
  moreBarcodes?: { barcode: string; quantity: number }[];
  /** Why an unknown line has no SKU. A conversion rule that empties the code puts all such barcodes on one line. */
  unknownReason?: 'unmapped' | 'conversion_empty';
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

function summaryLine(l: StubLine) {
  const emptied = l.unknownReason === 'conversion_empty';
  const scanned = [{ barcode: l.barcode, quantity: l.quantity }, ...(l.moreBarcodes ?? [])];
  const base = l.lineType === 'sku' ? `sku:${l.sku}` : `${l.lineType}:${emptied ? '' : l.barcode}`;
  return {
    lineKey: l.location ? `loc:${encodeURIComponent(l.location)}|${base}` : base,
    lineType: l.lineType, location: l.location ?? null, sku: l.sku ?? null,
    displayName: l.lineType === 'sku' ? (l.displayName ?? '') : '',
    quantity: scanned.reduce((sum, b) => sum + b.quantity, 0),
    unknownReason: l.lineType === 'unknown' ? (l.unknownReason ?? 'unmapped') : null,
    barcodes: scanned.map((b) => ({
      barcode: b.barcode, source: l.sku ? 'sku_ref' : null, ruleId: emptied ? 'rule-1' : null, convertedCode: emptied ? '' : b.barcode,
      multiplier: 1, effectiveQuantity: b.quantity, warnings: [],
    })),
  };
}

export interface ScanTallyStub {
  /** Every request answered: path with query, and whether it carried a bearer token. */
  requests: { path: string; authorized: boolean }[];
}

/**
 * Serves the given closed jobs in this browser context. The job list is filtered by status and updatedSince and served
 * in the API's order (updatedAt ascending), at most `limit` jobs and at most half of them a page, so a client that does
 * not follow the cursor misses the newest job.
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
    if (!stub.requests.at(-1)!.authorized) return json({ error: { code: 'unauthenticated', message: 'Authentication required' } }, 401);

    if (url.pathname === '/api/v1/jobs') {
      const status = url.searchParams.get('status');
      const since = url.searchParams.get('updatedSince');
      const listed = sorted.map(jobDto).filter((j) => (!status || j.status === status) && (!since || j.updatedAt >= since));
      const start = Number(url.searchParams.get('cursor') ?? 0);
      const end = start + Math.min(Number(url.searchParams.get('limit') ?? 50), Math.max(1, Math.floor(listed.length / 2)));
      return json({ jobs: listed.slice(start, end), nextCursor: end < listed.length ? String(end) : null });
    }
    const [, id, summary] = /^\/api\/v1\/jobs\/([^/]+)(\/summary)?$/.exec(url.pathname) ?? [];
    const job = jobs.find((j) => j.id === id);
    if (!job) return notFound();
    return json(summary ? { frozen: true, lines: job.lines.map(summaryLine) } : { job: jobDto(job) });
  });
  return stub;
}
