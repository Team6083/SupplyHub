import type { VendorOrderSummary } from '../../api/procurementHub/types';

/** An order that is cancelled or completed; drafts and placed, not yet completed orders are open. */
export const isEndedOrder = (o: Pick<VendorOrderSummary, 'status' | 'completed'>) => o.status === 'cancelled' || o.completed === true;
