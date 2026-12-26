import { useQuery, useQueryClient } from '@tanstack/react-query';
import { limitConcurrency } from '../limit';
import { PAGE_SIZE } from '../cursorPager';
import type { Requests } from './client';
import { useHubApi } from './useHubApi';
import { allPages } from './pages';
import { keys } from './keys';
import type { Candidate, Delivery, DeliveryLine, DeliveryLineRequest, DeliverySummary, MatchRequest, Page, Problem, ProblemAction, RefundBody, VendorOrderLine } from './types';
import { useHubMutation } from './useHubMutation';
import { ifMatch, writeVersioned } from '../versioned';
import { deliveryKey, problemKey } from './recordKeys';

export interface DeliveryFilters {
  voided?: 'true' | 'false';
  from?: string;
  to?: string;
  q?: string;
}

/** One page of GET /deliveries, newest first. */
export function useDeliveryList(filters: DeliveryFilters, cursor?: string, enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.deliveries({ ...filters, cursor }),
    enabled,
    queryFn: ({ signal }) =>
      api.get<Page<DeliverySummary>>('/deliveries', {
        query: { voided: filters.voided, from: filters.from || undefined, to: filters.to || undefined, q: filters.q?.trim() || undefined, cursor, limit: PAGE_SIZE },
        signal,
      }),
  });
}

/** GET /deliveries/{id}; `version` is the If-Match value for every write on the delivery and its lines. */
export function useDelivery(id: string | undefined) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.delivery(id),
    enabled: !!id,
    queryFn: ({ signal }) => api.get<Delivery>(`/deliveries/${id}`, { signal }),
  });
}

/** For Load latest: the delivery as it is now, or undefined when it cannot be read. */
export function useReloadDelivery(id: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return () =>
    qc
      .fetchQuery({ queryKey: keys.delivery(id), queryFn: ({ signal }) => api.get<Delivery>(`/deliveries/${id}`, { signal }), staleTime: 0 })
      .catch(() => undefined);
}

/** GET /delivery-lines: the matching worklist (unmatched and partial lines). */
export function usePendingLines(enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.pendingLines,
    enabled,
    queryFn: async ({ signal }) => (await api.get<{ items: DeliveryLine[] }>('/delivery-lines', { query: { matchState: 'unmatched,partial' }, signal })).items,
  });
}

const fetchProblems = async (api: Requests, status: 'open' | 'resolved', signal: AbortSignal) =>
  (await api.get<{ items: Problem[] }>('/problems', { query: { status }, signal })).items;

/** GET /problems?status=… (not voided). */
export function useProblems(status: 'open' | 'resolved', enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.problems(status),
    enabled,
    queryFn: ({ signal }) => fetchProblems(api, status, signal),
  });
}

/** For Load latest: the problem as it is now (there is no GET of one problem); null when it is gone, undefined when it cannot be read. */
export function useReloadProblem(id: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return async (): Promise<Problem | null | undefined> => {
    try {
      const lists = await Promise.all(
        (['open', 'resolved'] as const).map((status) =>
          qc.fetchQuery({ queryKey: keys.problems(status), queryFn: ({ signal }) => fetchProblems(api, status, signal), staleTime: 0 }),
        ),
      );
      return lists.flat().find((p) => p.id === id) ?? null;
    } catch {
      return undefined;
    }
  };
}

/** GET /vendor-order-lines?toClose=true: short lines without open problems, waiting for a close decision. */
export function useLinesToClose(enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.linesToClose,
    enabled,
    queryFn: async ({ signal }) => (await api.get<{ items: VendorOrderLine[] }>('/vendor-order-lines', { query: { toClose: true }, signal })).items,
  });
}

/** A new delivery filled from scan results can hold hundreds of lines, each asking for its candidates. */
const candidateSlot = limitConcurrency(4);

/**
 * GET /purchasing/match-candidates for a box line that is not saved yet; runs once the SKU or name has 2+ characters.
 * Lines of the chosen orders come first.
 */
export function useMatchCandidates(sku: string, name: string, orderIds: readonly string[]) {
  const api = useHubApi();
  const s = sku.trim();
  const n = name.trim();
  return useQuery({
    queryKey: keys.matchCandidates(s, n, orderIds),
    enabled: s.length >= 2 || n.length >= 2,
    queryFn: ({ signal }) =>
      candidateSlot(async () => {
        const query = { sku: s || undefined, name: n || undefined, vendorOrderIds: orderIds.join(',') || undefined };
        return (await api.get<{ items: Candidate[] }>('/purchasing/match-candidates', { query, signal })).items;
      }, signal),
  });
}

/** Every line of the chosen orders that can still take units (match-candidates by the orders alone). */
export function useOrderCandidates(orderIds: readonly string[]) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.matchCandidates('', '', orderIds),
    enabled: orderIds.length > 0,
    queryFn: async ({ signal }) =>
      (await api.get<{ items: Candidate[] }>('/purchasing/match-candidates', { query: { vendorOrderIds: orderIds.join(',') }, signal })).items,
  });
}

/** The deliveries, voided ones aside, that an order was chosen for. */
export function useDeliveriesOfOrder(vendorOrderId: string, enabled: boolean) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.deliveries({ vendorOrderId }),
    enabled,
    queryFn: ({ signal }) => allPages<DeliverySummary>(api, '/deliveries', { vendorOrderId, voided: 'false' }, signal),
  });
}

/** GET /delivery-lines/{id}/suggestions: candidates with the system's suggested split of the unmatched rest. */
export function useSuggestions(lineId: string) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.suggestions(lineId),
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => (await api.get<{ items: Candidate[] }>(`/delivery-lines/${lineId}/suggestions`, { signal })).items,
  });
}

export interface NewDelivery {
  receivedAt?: string;
  source: string;
  note: string;
  vendorOrderIds?: string[];
  lines: DeliveryLineRequest[];
}

/** POST /deliveries: one box with its lines and any matches made on the spot. `onSuccess` runs on the mutation itself, so it also runs when the page was left before the answer. */
export function useCreateDelivery(onSuccess?: (d: Delivery) => void) {
  const api = useHubApi();
  return useHubMutation<NewDelivery, Delivery>({
    mutationFn: (body) => api.post<Delivery>('/deliveries', body),
    onSuccess,
  });
}

/** A write on a delivery or one of its lines: `version` is the delivery's version in the data the user acted on. */
function useDeliveryMutation<TVars>(
  deliveryId: string,
  call: (api: Requests, vars: TVars, headers: { 'If-Match': string }, wrote: (result: Delivery) => void) => Promise<Delivery>,
) {
  const api = useHubApi();
  const qc = useQueryClient();
  return useHubMutation<TVars & { version: number }, Delivery>({
    mutationFn: async ({ version, ...vars }) => {
      const delivery = await writeVersioned(deliveryKey(deliveryId), version, (headers, wrote) => call(api, vars as TVars, headers, wrote));
      qc.setQueryData(keys.delivery(deliveryId), delivery);
      return delivery;
    },
  });
}

/**
 * PUT /delivery-lines/{id}/matches. With `markRest`, the rest of the line is then marked as needing no match with
 * that reason (the over-delivery shortcut), using the version the first write returned.
 */
export const useSetMatches = (deliveryId: string) =>
  useDeliveryMutation<{ lineId: string; matches: MatchRequest[]; markRest?: string }>(deliveryId, async (api, { lineId, matches, markRest }, headers, wrote) => {
    const d = await api.put<Delivery>(`/delivery-lines/${lineId}/matches`, { matches }, { headers });
    // The matches are saved even if the next request fails: a retry starts from this version.
    wrote(d);
    const line = d.lines.find((l) => l.id === lineId);
    if (!markRest || !line || (line.matchState !== 'unmatched' && line.matchState !== 'partial')) return d;
    return api.post<Delivery>(`/delivery-lines/${lineId}/no-match`, { reason: markRest }, { headers: ifMatch(d.version) });
  });

/** POST /delivery-lines/{id}/no-match or …/no-match/undo, both with a reason. */
export const useNoMatch = (deliveryId: string) =>
  useDeliveryMutation<{ lineId: string; undo: boolean; reason: string }>(deliveryId, (api, { lineId, undo, reason }, headers) =>
    api.post<Delivery>(`/delivery-lines/${lineId}/no-match${undo ? '/undo' : ''}`, { reason }, { headers }),
  );

/** POST /deliveries/{id}/void with a reason (409 blocked_by_dependency lists what to undo first). */
export const useVoidDelivery = (deliveryId: string) =>
  useDeliveryMutation<{ reason: string }>(deliveryId, (api, { reason }, headers) =>
    api.post<Delivery>(`/deliveries/${deliveryId}/void`, { reason }, { headers }),
  );

/** PUT /deliveries/{id}/vendor-orders: replaces the orders the box is said to contain; matches stay. */
export const useSetDeliveryVendorOrders = (deliveryId: string) =>
  useDeliveryMutation<{ vendorOrderIds: string[] }>(deliveryId, (api, { vendorOrderIds }, headers) =>
    api.put<Delivery>(`/deliveries/${deliveryId}/vendor-orders`, { vendorOrderIds }, { headers }),
  );

/** POST /problems/{id}/resolve with the problem's own version in If-Match. */
export function useResolveProblem() {
  const api = useHubApi();
  return useHubMutation<{ problem: Problem; action: ProblemAction; refund: RefundBody | null; note: string }, Problem>({
    mutationFn: ({ problem, ...body }) =>
      writeVersioned(problemKey(problem.id), problem.version, (headers) => api.post<Problem>(`/problems/${problem.id}/resolve`, body, { headers })),
  });
}

/** POST /problems/{id}/unresolve: undo a resolution; its refund entry is voided. */
export function useUnresolveProblem() {
  const api = useHubApi();
  return useHubMutation<{ problem: Problem; reason: string }, Problem>({
    mutationFn: ({ problem, reason }) =>
      writeVersioned(problemKey(problem.id), problem.version, (headers) => api.post<Problem>(`/problems/${problem.id}/unresolve`, { reason }, { headers })),
  });
}

/** The delivery records, voided ones aside, whose note (or source) mentions `text`; asked afresh every time. */
export function useDeliveriesMentioning(text: string) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.deliveries({ mentioning: text }),
    staleTime: 0,
    queryFn: async ({ signal }) => (await api.get<Page<DeliverySummary>>('/deliveries', { query: { q: text, voided: 'false', limit: 5 }, signal })).items,
  });
}
