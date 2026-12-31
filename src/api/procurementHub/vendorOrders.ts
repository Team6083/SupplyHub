import { skipToken, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Requests } from './client';
import { useHubApi } from './useHubApi';
import { allPages } from './pages';
import { PAGE_SIZE } from '../cursorPager';
import { AUDIT_PAGE_SIZE, keys } from './keys';
import type { AuditEvent, CostEntry, CostEntryBody, Page, QueueGroup, RefundBody, VendorOrder, VendorOrderLine, VendorOrderSummary } from './types';
import { useHubMutation } from './useHubMutation';
import { ifMatch, writeVersioned } from '../versioned';
import { orderKey } from './recordKeys';

/** GET /purchasing/queue: approved items with quantity still to purchase, grouped by vendor. */
export function useQueue(enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.queue,
    enabled,
    queryFn: async ({ signal }) => (await api.get<{ items: QueueGroup[] }>('/purchasing/queue', { signal })).items,
  });
}

export interface OrderFilters {
  status?: string;
  vendorId?: string;
  teamId?: string;
  /** `me`: only orders the caller owns. */
  ownerId?: string;
  /** `me`: only orders the caller is a buyer of. */
  buyerId?: string;
  /** `false`: placed orders not completed yet. */
  completed?: string;
  receivingState?: string;
  accountingState?: string;
  q?: string;
}

/** One page of GET /vendor-orders; `cursor` is that of the page (none on the first). */
export function useVendorOrderPage(filters: OrderFilters, cursor?: string, enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.orders({ ...filters, cursor }),
    enabled,
    queryFn: ({ signal }) =>
      api.get<Page<VendorOrderSummary>>('/vendor-orders', {
        query: { status: filters.status || undefined, vendorId: filters.vendorId || undefined, teamId: filters.teamId || undefined, ownerId: filters.ownerId || undefined, buyerId: filters.buyerId || undefined, completed: filters.completed || undefined, receivingState: filters.receivingState || undefined, accountingState: filters.accountingState || undefined, q: filters.q?.trim() || undefined, cursor, limit: PAGE_SIZE },
        signal,
      }),
  });
}

/** The placed orders that are not fully received, newest first: what a delivery can be said to contain. */
export function useOpenOrders() {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.orders({ open: true }),
    queryFn: async ({ signal }) => {
      // The list filters by one receiving state at a time; asking for both leaves out the received ones, which pile up.
      const lists = await Promise.all(
        ['none', 'partial'].map((receivingState) => allPages<VendorOrderSummary>(api, '/vendor-orders', { status: 'placed', receivingState }, signal)),
      );
      // An order can move from one state to the other between the two requests.
      return [...new Map(lists.flat().map((o) => [o.id, o])).values()].sort((a, b) => b.number - a.number);
    },
  });
}

/** For Load latest after a conflict: the queue's items as they are now (undefined when they cannot be fetched). */
export function useReloadQueue() {
  const api = useHubApi();
  const qc = useQueryClient();
  return () =>
    qc
      .fetchQuery({ queryKey: keys.queue, queryFn: async () => (await api.get<{ items: QueueGroup[] }>('/purchasing/queue')).items, staleTime: 0 })
      .catch(() => undefined);
}

/** For Load latest after a conflict: the order as it is now (undefined when it cannot be fetched). */
export function useReloadOrder(id: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return () => qc.fetchQuery({ queryKey: keys.order(id), queryFn: () => api.get<VendorOrder>(`/vendor-orders/${id}`), staleTime: 0 }).catch(() => undefined);
}

/** GET /vendor-orders/{id}; `version` in the body is the If-Match value for every write on the order. */
export function useVendorOrder(id: string | undefined) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.order(id),
    enabled: !!id,
    queryFn: ({ signal }) => api.get<VendorOrder>(`/vendor-orders/${id}`, { signal }),
  });
}

/** Order timeline (lines, cost entries and problems included), newest first. */
export function useOrderAudit(id: string | undefined) {
  const api = useHubApi();
  return useInfiniteQuery({
    queryKey: keys.orderAudit(id),
    enabled: !!id,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      api.get<Page<AuditEvent>>('/audit', { query: { objectType: 'vendor_order', objectId: id, order: 'desc', limit: AUDIT_PAGE_SIZE, cursor: pageParam }, signal }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** A write on a vendor order (or one of its lines or cost entries): `version` is the order's version in the data the user acted on. */
function useOrderMutation<TVars>(orderId: string, call: (api: Requests, vars: TVars, headers: { 'If-Match': string }) => Promise<VendorOrder>) {
  const api = useHubApi();
  const qc = useQueryClient();
  return useHubMutation<TVars & { version: number }, VendorOrder>({
    mutationFn: async ({ version, ...vars }) => {
      const order = await writeVersioned(orderKey(orderId), version, (headers) => call(api, vars as TVars, headers));
      qc.setQueryData(keys.order(orderId), order);
      // Only this answer says so; the refetch that follows does not.
      if (order.allocationsReset) qc.setQueryData(keys.orderSplitsReset(orderId), true);
      return order;
    },
  });
}

/** Whether a write on the order reset the splits of cost entries, until `dismiss`. */
export function useSplitsReset(orderId: string) {
  const qc = useQueryClient();
  const key = keys.orderSplitsReset(orderId);
  const q = useQuery<boolean>({ queryKey: key, queryFn: skipToken });
  return { splitsReset: q.data ?? false, dismiss: () => void qc.setQueryData(key, false) };
}

export interface LineBody {
  teamId: string;
  name: string;
  sku: string;
  quantity: number;
  /** A PUT replaces the line and an omitted value means 1, so every one sends the current value. */
  unitsPerPack: number;
  unitPrice: string | null;
}

export const useAddLine = (orderId: string) =>
  useOrderMutation<{ itemId?: string } & Partial<LineBody>>(orderId, (api, body, headers) => api.post<VendorOrder>(`/vendor-orders/${orderId}/lines`, body, { headers }));

export const usePutLine = (orderId: string) =>
  useOrderMutation<{ line: VendorOrderLine; body: LineBody }>(orderId, (api, { line, body }, headers) =>
    api.put<VendorOrder>(`/vendor-order-lines/${line.id}`, body, { headers }),
  );

export const useDeleteLine = (orderId: string) =>
  useOrderMutation<{ line: VendorOrderLine }>(orderId, (api, { line }, headers) => api.delete<VendorOrder>(`/vendor-order-lines/${line.id}`, { headers }));

export interface OrderBody {
  vendorId: string;
  currency: string;
  ownerIds: string[];
  /** Omitted keeps the buyers. */
  buyerIds?: string[];
  externalOrderNo: string;
  chargedAmountBase: string | null;
  expectedDeliveryDate: string;
  paymentNote: string;
}

export const usePutOrder = (orderId: string) =>
  useOrderMutation<OrderBody>(orderId, (api, body, headers) => api.put<VendorOrder>(`/vendor-orders/${orderId}`, body, { headers }));

export type OrderAction = 'place' | 'unplace' | 'cancel' | 'uncancel';
export const useOrderAction = (orderId: string) =>
  useOrderMutation<{ action: OrderAction; reason?: string }>(orderId, (api, { action, reason }, headers) =>
    api.post<VendorOrder>(`/vendor-orders/${orderId}/${action}`, action === 'place' ? undefined : { reason }, { headers }),
  );

export const useCloseLine = (orderId: string) =>
  useOrderMutation<{ line: VendorOrderLine; type: 'short_accepted' | 'not_obtained'; reason: string; refund: RefundBody | null }>(orderId, (api, { line, ...body }, headers) =>
    api.post<VendorOrder>(`/vendor-order-lines/${line.id}/close`, body, { headers }),
  );

/** POST /vendor-orders/{id}/cost-entries: refunds and extra charges need a placed order. */
export const useCreateCostEntry = (orderId: string) =>
  useOrderMutation<CostEntryBody>(orderId, (api, body, headers) => api.post<VendorOrder>(`/vendor-orders/${orderId}/cost-entries`, body, { headers }));

/** PUT /cost-entries/{id}: replaces the entry (draft or placed). */
export const usePutCostEntry = (orderId: string) =>
  useOrderMutation<{ entry: CostEntry; body: CostEntryBody }>(orderId, (api, { entry, body }, headers) =>
    api.put<VendorOrder>(`/cost-entries/${entry.id}`, body, { headers }),
  );

/** DELETE /cost-entries/{id}: draft orders only. */
export const useDeleteCostEntry = (orderId: string) =>
  useOrderMutation<{ entry: CostEntry }>(orderId, (api, { entry }, headers) => api.delete<VendorOrder>(`/cost-entries/${entry.id}`, { headers }));

/** POST /cost-entries/{id}/void: placed orders; entries of a problem or closure are voided by undoing it (409). */
export const useVoidCostEntry = (orderId: string) =>
  useOrderMutation<{ entry: CostEntry; reason: string }>(orderId, (api, { entry, reason }, headers) =>
    api.post<VendorOrder>(`/cost-entries/${entry.id}/void`, { reason }, { headers }),
  );

export const useReopenLine = (orderId: string) =>
  useOrderMutation<{ line: VendorOrderLine; reason: string }>(orderId, (api, { line, reason }, headers) =>
    api.post<VendorOrder>(`/vendor-order-lines/${line.id}/reopen`, { reason }, { headers }),
  );

/** POST /vendor-orders: a draft for a vendor, with one line per item given. */
export function useCreateOrder() {
  const api = useHubApi();
  return useHubMutation<{ vendorId: string; currency?: string; itemIds?: string[]; ownerIds?: string[] }, VendorOrder>({
    mutationFn: (body) => api.post<VendorOrder>('/vendor-orders', body),
  });
}

/**
 * Adds items to an existing draft order, one line each. The first write takes the order's version from the summary
 * the user picked; each later one the version the previous write returned. Queued behind other writes on the order.
 * It stops at the first item that fails; `onAdded` has been told of those before it.
 */
export function useAddItemsToOrder() {
  const api = useHubApi();
  return useHubMutation<{ orderId: string; version: number; itemIds: string[]; onAdded?: (itemId: string) => void }, VendorOrder>({
    mutationFn: ({ orderId, version, itemIds, onAdded }) =>
      writeVersioned(orderKey(orderId), version, async (first, wrote) => {
        let headers = first;
        let cur: VendorOrder | undefined;
        for (const itemId of itemIds) {
          cur = await api.post<VendorOrder>(`/vendor-orders/${orderId}/lines`, { itemId }, { headers });
          headers = ifMatch(cur.version);
          wrote(cur);
          onAdded?.(itemId);
        }
        return cur as VendorOrder;
      }),
  });
}
