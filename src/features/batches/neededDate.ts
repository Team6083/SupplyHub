import type { Fulfillment, ItemStatus } from '../../api/procurementHub/types';
import { todayLocal } from '../dates';

export type NeededState = 'overdue' | 'soon';

/** Nothing more is bought or received for the item. */
export const isFinished = (f: Fulfillment | null | undefined) => f === 'received' || f === 'closed' || f === 'unpurchasable' || f === 'external';

/** How urgent a needed-by date (`YYYY-MM-DD`) is: past, or from today through today + 7. Compared as local calendar dates. */
export function neededState(neededBy: string | null | undefined, now = new Date()): NeededState | null {
  if (!neededBy) return null;
  if (neededBy < todayLocal(now)) return 'overdue';
  return neededBy <= todayLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7)) ? 'soon' : null;
}

/**
 * The state of an item's date while it can still matter. `fulfillment` is null before purchasing; undefined means the
 * caller is not sent it, so whether the item is finished is unknown and nothing is claimed.
 */
export function itemNeededState(i: { neededBy?: string | null; status: ItemStatus; fulfillment?: Fulfillment | null }, now?: Date): NeededState | null {
  if (i.status === 'withdrawn' || i.status === 'rejected' || i.fulfillment === undefined || isFinished(i.fulfillment)) return null;
  return neededState(i.neededBy, now);
}

/** The items with the earliest needed-by date first and those without one last; otherwise the order stays. */
export function byNeededDate<T extends { neededBy?: string | null }>(items: readonly T[]): T[] {
  const key = (i: T) => i.neededBy || '9999-99-99';
  return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
