import type { MatchRequest } from '../../api/procurementHub/types';

export interface Slot {
  vendorOrderLineId: string;
  /** How many units the vendor order line can still take. */
  capacity: number;
}

/**
 * Splits a box line over the chosen vendor order lines in order, good units first, never past a line's capacity
 * (the server's suggestion rule). What does not fit is returned as `left` and stays pending.
 */
export function allocate(slots: Slot[], good: number, problem: number): { matches: MatchRequest[]; left: number } {
  const matches: MatchRequest[] = [];
  for (const s of slots) {
    const g = Math.min(Math.max(s.capacity, 0), good);
    const p = Math.min(Math.max(s.capacity, 0) - g, problem);
    good -= g;
    problem -= p;
    if (g + p > 0) matches.push({ vendorOrderLineId: s.vendorOrderLineId, goodQuantity: g, problemQuantity: p });
  }
  return { matches, left: good + problem };
}

/**
 * allocate for all lines of one box, in order: what earlier lines take of a vendor order line is no longer there for
 * later ones (two lines can pick the same one, for instance with SKUs that differ only in case).
 */
export function allocateBox(lines: { chosen: Slot[]; good: number; problem: number }[]): { matches: MatchRequest[]; left: number }[] {
  const taken = new Map<string, number>();
  return lines.map(({ chosen, good, problem }) => {
    const free = chosen.map((s) => ({ ...s, capacity: s.capacity - (taken.get(s.vendorOrderLineId) ?? 0) }));
    const result = allocate(free, good, problem);
    for (const m of result.matches) taken.set(m.vendorOrderLineId, (taken.get(m.vendorOrderLineId) ?? 0) + m.goodQuantity + m.problemQuantity);
    return result;
  });
}

/** A quantity input's value as a whole number of at least 0, or null when it is not one. */
export function parseCount(v: string): number | null {
  const s = v.trim();
  if (s === '') return 0;
  return /^\d+$/.test(s) ? Number(s) : null;
}
