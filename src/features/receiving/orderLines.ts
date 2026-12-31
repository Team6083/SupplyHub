/**
 * The outstanding lines of the chosen vendor orders on a new delivery: the receiver enters what arrived, and only
 * the lines with a quantity become delivery lines. Pure functions.
 */
import type { Candidate } from '../../api/procurementHub/types';
import { parseCount } from './allocate';
import type { BoxLineDraft } from './BoxLineCard';
import type { ScanItem } from './scanImport';

export interface ReceivedLine {
  vendorOrderLineId: string;
  vendorOrderId: string;
  vendorOrderNumber: number;
  vendorName: string;
  lineNo: number;
  name: string;
  sku: string;
  unitsPerPack: number;
  capacity: number;
  /** The quantity as typed; empty until something is entered. */
  good: string;
  /** The quantity includes a scan result, so a further one adds to it instead of replacing it. */
  fromScan: boolean;
}

export interface OrderRow extends ReceivedLine {
  /** It had a quantity entered and no longer takes units: it is registered unmatched. */
  gone: boolean;
}

/** The lines to show: those the server offers, then entered ones it no longer does (never dropping a quantity). */
export function orderRows(orderIds: readonly string[], entered: ReceivedLine[], candidates: Candidate[] | undefined): OrderRow[] {
  const chosen = new Set(orderIds);
  const offered = (candidates ?? [])
    .filter((c) => chosen.has(c.vendorOrderId))
    .map((c) => {
      const e = entered.find((x) => x.vendorOrderLineId === c.vendorOrderLineId);
      const { vendorOrderLineId, vendorOrderId, vendorOrderNumber, vendorName, lineNo, name, sku, unitsPerPack, capacity } = c;
      return { vendorOrderLineId, vendorOrderId, vendorOrderNumber, vendorName, lineNo, name, sku, unitsPerPack, capacity, good: e?.good ?? '', fromScan: e?.fromScan ?? false, gone: false };
    });
  const listed = new Set(offered.map((r) => r.vendorOrderLineId));
  const others = entered
    .filter((e) => chosen.has(e.vendorOrderId) && e.good.trim() && !listed.has(e.vendorOrderLineId))
    .map((e) => (candidates ? { ...e, capacity: 0, gone: true } : { ...e, gone: false }));
  return [...offered, ...others];
}

/** `entered` with the given lines' quantities replaced. */
export function withEntered(entered: ReceivedLine[], changed: ReceivedLine[]): ReceivedLine[] {
  const ids = new Set(changed.map((c) => c.vendorOrderLineId));
  return [...entered.filter((e) => !ids.has(e.vendorOrderLineId)), ...changed];
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** The index of the box line that already holds what this order line is, or -1. */
export function coveringLine(row: ReceivedLine, lines: BoxLineDraft[]): number {
  return lines.findIndex(
    (l) =>
      l.chosen.some((s) => s.vendorOrderLineId === row.vendorOrderLineId) ||
      (row.sku && l.sku.trim() ? same(l.sku, row.sku) : !!l.name.trim() && same(l.name, row.name)),
  );
}

/**
 * Puts scanned quantities on the order lines with the same SKU, filling them in order with any excess on the last, so
 * nothing is counted both there and on a line of its own. A scan is a count of the box, so it replaces a quantity
 * typed by hand and adds to an earlier scan's. Returns the changed order lines and the items that stay box lines:
 * those of no order line, and those whose SKU is already a box line.
 */
export function placeScan(rows: OrderRow[], lines: BoxLineDraft[], items: ScanItem[]): { changed: ReceivedLine[]; rest: ScanItem[] } {
  const changed: ReceivedLine[] = [];
  const rest: ScanItem[] = [];
  for (const item of items) {
    const targets = item.sku && !lines.some((l) => same(l.sku, item.sku)) ? rows.filter((r) => !r.gone && same(r.sku, item.sku)) : [];
    if (targets.length === 0) {
      rest.push(item);
      continue;
    }
    let left = targets.reduce((sum, r) => sum + (r.fromScan ? (parseCount(r.good) ?? 0) : 0), item.quantity);
    targets.forEach((r, i) => {
      const take = i === targets.length - 1 ? left : Math.min(left, r.capacity);
      left -= take;
      changed.push({ ...r, good: take > 0 ? String(take) : '', fromScan: take > 0 });
    });
  }
  return { changed, rest };
}
