import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useHubApi } from './useHubApi';
import { PAGE_SIZE } from '../cursorPager';
import { deleteBatch, matchBatchVendors, submitBatchProposal } from './generated/endpoints';
import { AUDIT_PAGE_SIZE, keys } from './keys';
import type {
  AssignmentsRequest, AuditEvent, Batch, BatchAction, BatchStatus, Item, ItemRequest, ItemWithLines, MatchVendorsResult, MoveItemsRequest, MoveItemsResult, MyTasks,
  Page, PatchBatchRequest, ReviewRequest, ReviewResult,
} from './types';
import { useHubMutation } from './useHubMutation';
import { ifMatch, writeVersioned } from '../versioned';
import type { Requests } from './client';
import { batchKey, itemKey, moveKey, reviewKey } from './recordKeys';

interface Versioned {
  version: number;
}

/** The purchasing progress, which a purchaser or receiver outside the team is not sent. */
type Progress = 'orderedQuantity' | 'receivedQuantity' | 'toPurchaseQuantity' | 'fulfillment' | 'costBase';
/** An item of a batch as the caller is sent it. */
export type BatchItem = Omit<Item, Progress> & Partial<Pick<Item, Progress>>;
export type BatchItemWithLines = Omit<ItemWithLines, Progress> & Partial<Pick<ItemWithLines, Progress>>;

export interface BatchFilters {
  teamId?: string;
  status?: string;
  q?: string;
}


/** One page of GET /batches: the one after `cursor`, the first without it. */
export function useBatchPage(filters: BatchFilters, cursor: string | undefined, enabled = true) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.batches({ ...filters, page: cursor ?? '' }),
    enabled,
    queryFn: ({ signal }) =>
      api.get<Page<Batch>>('/batches', {
        query: { teamId: filters.teamId || undefined, status: filters.status || undefined, q: filters.q?.trim() || undefined, cursor, limit: PAGE_SIZE },
        signal,
      }),
  });
}

/** Every batch of the team in one of these statuses, for choosing among them: all pages of each. */
export function useTeamBatches(teamId: string, statuses: BatchStatus[]) {
  const api = useHubApi();
  return useQuery({
    queryKey: keys.batches({ teamId, statuses }),
    queryFn: async ({ signal }) => {
      const ofStatus = async (status: BatchStatus) => {
        const out: Batch[] = [];
        let cursor: string | undefined;
        do {
          const page = await api.get<Page<Batch>>('/batches', { query: { teamId, status, cursor, limit: 100 }, signal });
          out.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        return out;
      };
      return (await Promise.all(statuses.map(ofStatus))).flat();
    },
  });
}

/** GET /batches/{id}; its `version` is the If-Match value for writes on the batch. */
export function useBatch(id: string | undefined) {
  const api = useHubApi();
  return useQuery({ queryKey: keys.batch(id), enabled: !!id, queryFn: ({ signal }) => api.get<Batch>(`/batches/${id}`, { signal }) });
}

// Purchasers and receivers outside the team get a restricted item projection without `lines`.
const fetchItems = async (api: Requests, batchId: string | undefined, signal?: AbortSignal) =>
  (await api.get<{ items: BatchItemWithLines[] }>(`/batches/${batchId}/items`, { signal })).items.map((i) => ({ ...i, lines: i.lines ?? [] }));

export function useItems(batchId: string | undefined) {
  const api = useHubApi();
  return useQuery({ queryKey: keys.items(batchId), enabled: !!batchId, queryFn: ({ signal }) => fetchItems(api, batchId, signal) });
}

/** For Load latest: the batch as it is now, or undefined when it cannot be read (the lock then stays). */
export function useReloadBatch(id: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return () => qc.fetchQuery({ queryKey: keys.batch(id), queryFn: () => api.get<Batch>(`/batches/${id}`), staleTime: 0 }).catch(() => undefined);
}

/** For Load latest: the batch's items as they are now, or undefined when they cannot be read. */
export function useReloadItems(batchId: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return () => qc.fetchQuery({ queryKey: keys.items(batchId), queryFn: ({ signal }) => fetchItems(api, batchId, signal), staleTime: 0 }).catch(() => undefined);
}

/** Batch timeline (includes item events), newest first, cursor-paginated. */
export function useBatchAudit(batchId: string | undefined) {
  const api = useHubApi();
  return useInfiniteQuery({
    queryKey: keys.batchAudit(batchId),
    enabled: !!batchId,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      api.get<Page<AuditEvent>>('/audit', { query: { objectType: 'batch', objectId: batchId, order: 'desc', limit: AUDIT_PAGE_SIZE, cursor: pageParam }, signal }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useMyTasks() {
  const api = useHubApi();
  return useQuery({ queryKey: keys.tasks, queryFn: ({ signal }) => api.get<MyTasks>('/me/tasks', { signal }) });
}

export function useCreateBatch(teamId: string) {
  const api = useHubApi();
  return useHubMutation<{ title: string; description: string; propose: boolean }, Batch>({
    mutationFn: (body) => api.post<Batch>(`/teams/${teamId}/batches`, body),
  });
}

/** A write on the batch itself: `version` is the batch's version in the data the user acted on. */
function useBatchCall<TVars>(batchId: string, call: (api: Requests, vars: TVars, headers: { 'If-Match': string }) => Promise<Batch>) {
  const api = useHubApi();
  const qc = useQueryClient();
  return useHubMutation<TVars & Versioned, Batch>({
    mutationFn: async ({ version, ...vars }) => {
      const batch = await writeVersioned(batchKey(batchId), version, (headers) => call(api, vars as TVars, headers));
      qc.setQueryData(keys.batch(batchId), batch);
      return batch;
    },
  });
}

interface Transition extends Versioned {
  action: BatchAction;
  reason?: string;
  deadline?: string;
  purchaseOutside?: boolean;
  /**
   * Present when `deadline` must be saved before the transition: the server keeps the deadline a batch already has when
   * it opens. Receives the batch as saved.
   */
  onDeadlineSaved?: (saved: Batch) => void;
}

export function useTransition(batchId: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return useHubMutation<Transition, Batch>({
    mutationFn: async ({ version, onDeadlineSaved, ...body }) => {
      const batch = await writeVersioned(batchKey(batchId), version, async (headers, wrote) => {
        const post = (h: typeof headers) => api.post<Batch>(`/batches/${batchId}/transitions`, body, { headers: h });
        if (!onDeadlineSaved) return post(headers);
        const saved = await api.patch<Batch>(`/batches/${batchId}`, { deadline: body.deadline }, { headers });
        wrote(saved);
        onDeadlineSaved(saved);
        return post(ifMatch(saved.version));
      });
      qc.setQueryData(keys.batch(batchId), batch);
      return batch;
    },
  });
}

/** POST /batches/{id}/submit_proposal: the proposer turns a proposal draft into a proposal. */
export const useSubmitProposal = (batchId: string) =>
  useBatchCall<object>(batchId, (_api, _vars, headers) => submitBatchProposal(batchId, headers));

/** DELETE /batches/{id}: hard delete of a proposal draft (204); the variable is the batch's version. */
export const useDeleteBatch = (batchId: string) =>
  useHubMutation<number, void>({ mutationFn: (version) => writeVersioned(batchKey(batchId), version, (headers) => deleteBatch(batchId, headers)) });

export const usePatchBatch = (batchId: string) =>
  useBatchCall<PatchBatchRequest>(batchId, (api, body, headers) => api.patch<Batch>(`/batches/${batchId}`, body, { headers }));

export const useSetAssignments = (batchId: string) =>
  useBatchCall<AssignmentsRequest>(batchId, (api, body, headers) =>
    api.put<Batch>(`/batches/${batchId}/assignments`, body, { headers }),
  );

export function useAddItem(batchId: string) {
  const api = useHubApi();
  return useHubMutation<ItemRequest, Item>({
    mutationFn: (body) => api.post<Item>(`/batches/${batchId}/items`, body),
  });
}

/** PUT /items/{id}; `item` carries the version of the data the user acted on. */
export function usePutItem() {
  const api = useHubApi();
  const qc = useQueryClient();
  return useHubMutation<{ item: Pick<Item, 'id' | 'version'>; body: ItemRequest }, Item>({
    mutationFn: ({ item, body }) => writeVersioned(itemKey(item.id), item.version, (headers) => api.put<Item>(`/items/${item.id}`, body, { headers })),
    // Settle only once the batch's items are refetched (successfully or not), so the inline quantity edit unlocks with
    // the saved version on screen. cancelRefetch: false joins the refetch useHubMutation already started.
    onSuccess: (saved) => qc.invalidateQueries({ queryKey: keys.items(saved.batchId) }, { cancelRefetch: false }),
  });
}

/** PUT /items/{id}/needed-by: the date of an approved item, null to clear it. */
export function useSetNeededBy() {
  const api = useHubApi();
  return useHubMutation<{ item: Pick<Item, 'id' | 'version'>; neededBy: string | null }, Item>({
    mutationFn: ({ item, neededBy }) => writeVersioned(itemKey(item.id), item.version, (headers) => api.put<Item>(`/items/${item.id}/needed-by`, { neededBy }, { headers })),
  });
}

/** DELETE /items/{id}: hard delete of an item that was never reviewed (204). */
export function useDeleteItem() {
  const api = useHubApi();
  return useHubMutation<Pick<Item, 'id' | 'version'>, void>({
    mutationFn: (item) => writeVersioned(itemKey(item.id), item.version, (headers) => api.delete<void>(`/items/${item.id}`, { headers })),
  });
}

type ItemAction = 'withdraw' | 'resubmit' | 'force-reject' | 'unpurchasable' | 'unpurchasable/undo' | 'external' | 'external/undo' | 'review/undo';
const REASON_ACTIONS: ItemAction[] = ['force-reject', 'unpurchasable', 'unpurchasable/undo', 'external', 'external/undo', 'review/undo'];

export function useItemAction() {
  const api = useHubApi();
  return useHubMutation<{ item: Pick<Item, 'id' | 'version'>; action: ItemAction; reason?: string; note?: string }, Item>({
    mutationFn: ({ item, action, reason, note }) =>
      writeVersioned(itemKey(item.id), item.version, (headers) =>
        api.post<Item>(`/items/${item.id}/${action}`, REASON_ACTIONS.includes(action) ? { reason } : action === 'resubmit' && note ? { resubmitNote: note } : undefined, { headers }),
      ),
  });
}

/**
 * POST /batches/{id}/reviews: decisions on items (each carries its own version in the body), no If-Match on the
 * batch. A 412 names the stale ones (`details.items`) and locks reviews of this batch until Load latest.
 */
export function useReview(batchId: string) {
  const api = useHubApi();
  const qc = useQueryClient();
  return useHubMutation<ReviewRequest, Batch>({
    mutationFn: async (body) => {
      const batch = await writeVersioned(reviewKey(batchId), 0, async () => (await api.post<ReviewResult>(`/batches/${batchId}/reviews`, body)).batch);
      qc.setQueryData(keys.batch(batchId), batch);
      return batch;
    },
  });
}

/** POST /batches/{id}/match-vendors: links items to vendors added after they were written; the result says what was linked. */
export function useMatchVendors(batchId: string) {
  const qc = useQueryClient();
  return useHubMutation<Versioned, MatchVendorsResult>({
    mutationFn: async ({ version }) => {
      let result: MatchVendorsResult | undefined;
      await writeVersioned(batchKey(batchId), version, async (headers) => (result = await matchBatchVendors(batchId, headers)).batch);
      qc.setQueryData(keys.batch(batchId), result!.batch);
      return result!;
    },
  });
}

/**
 * POST /batches/{id}/items/move: all or nothing, each item with its own version in the body. A 412 names the stale ones
 * (`details.items`) and locks moves out of this batch until Load latest.
 */
export function useMoveItems(batchId: string) {
  const api = useHubApi();
  return useHubMutation<MoveItemsRequest, MoveItemsResult>({
    mutationFn: async (body) => {
      let result: MoveItemsResult | undefined;
      await writeVersioned(moveKey(batchId), 0, async () => (result = await api.post<MoveItemsResult>(`/batches/${batchId}/items/move`, body)).batch);
      return result!;
    },
  });
}
