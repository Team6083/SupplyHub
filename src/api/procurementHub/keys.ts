import { PREFIX } from './mutator';

/** A hand-written query key starts with a segment under this backend's prefix, like the generated ones. */
const k = (name: string) => `${PREFIX}/${name}`;

/**
 * Every hand-written query key of this backend. Refetching after writes covers the whole backend
 * (useHubMutation.ts), so these exist only to name the cache entries consistently: one prefix per resource, the
 * record id next, then sub-resources.
 */
export const keys = {
  meta: [k('meta')] as const,
  /** The same key as the generated getGetMeQueryKey(). */
  me: [k('me')] as const,
  tasks: [k('tasks')] as const,
  teams: [k('teams')] as const,
  team: (id: string | undefined) => [k('team'), id] as const,
  members: (teamId: string | undefined) => [k('team'), teamId, 'members'] as const,
  userSearch: (q: string) => [k('users'), 'search', q] as const,
  roleHolders: (role: string) => [k('users'), 'role', role] as const,
  batches: (filters: object) => [k('batches'), filters] as const,
  batch: (id: string | undefined) => [k('batch'), id] as const,
  items: (batchId: string | undefined) => [k('batch'), batchId, 'items'] as const,
  batchAudit: (batchId: string | undefined) => [k('batch'), batchId, 'audit'] as const,
  queue: [k('purchasing'), 'queue'] as const,
  matchCandidates: (sku: string, name: string, orderIds: readonly string[]) => [k('purchasing'), 'match-candidates', sku, name, orderIds] as const,
  orders: (filters: object) => [k('vendor-order-list'), filters] as const,
  order: (id: string | undefined) => [k('vendor-order'), id] as const,
  /** Not from the server: a write said it reset cost splits, and the user has not closed the warning yet. */
  orderSplitsReset: (id: string | undefined) => [k('vendor-order'), id, 'splits-reset'] as const,
  orderAudit: (id: string | undefined) => [k('vendor-order'), id, 'audit'] as const,
  linesToClose: [k('vendor-order-lines'), 'to-close'] as const,
  deliveries: (filters: object) => [k('delivery-list'), filters] as const,
  delivery: (id: string | undefined) => [k('delivery'), id] as const,
  pendingLines: [k('delivery-lines'), 'pending'] as const,
  suggestions: (lineId: string) => [k('delivery-line'), lineId, 'suggestions'] as const,
  problems: (status: string) => [k('problems'), status] as const,
  roleMappings: [k('role-mappings')] as const,
};

/** Audit timelines are fetched in pages of this size. */
export const AUDIT_PAGE_SIZE = 50;
