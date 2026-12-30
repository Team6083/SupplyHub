import type { Me, VendorOrder } from '../../api/procurementHub/types';

export interface OrderRights {
  /** Everything on the order: a purchaser who sees all of it. */
  canManage: boolean;
  /** Prices, ordering and payment details, with-checkout costs and placing: also the order's buyers. */
  canBuy: boolean;
}

type Caller = Pick<Me, 'id' | 'isPurchaser' | 'isReceiver' | 'isSystemAdmin' | 'memberships'>;

/** What the user may do with a vendor order, whatever its status (the status limits each action where it is offered). */
export function orderRights(order: Pick<VendorOrder, 'restricted' | 'buyers'> | undefined, me: Caller | undefined): OrderRights {
  if (!order || !me || order.restricted) return { canManage: false, canBuy: false };
  return { canManage: me.isPurchaser, canBuy: me.isPurchaser || order.buyers.some((b) => b.id === me.id) };
}

/**
 * Whether to link a line to its batch. A buyer sees the lines of every team, but being a buyer opens no batch: without
 * a role that reads them all, only their own teams' batches are linked.
 */
export function linksBatch(order: Pick<VendorOrder, 'buyers'>, me: Caller | undefined, teamId: string): boolean {
  if (!me || me.isPurchaser || me.isReceiver || me.isSystemAdmin || !order.buyers.some((b) => b.id === me.id)) return true;
  return me.memberships.some((m) => m.teamId === teamId);
}
