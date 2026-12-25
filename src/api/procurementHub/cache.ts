import type { QueryClient } from '@tanstack/react-query';
import { PREFIX } from './mutator';

/**
 * Marks every query of this backend (and of no other) stale, so those on screen refetch. One write here changes many
 * objects (a delivery changes orders, items and batches), so listing them per write would keep missing some.
 */
export function invalidateHub(qc: QueryClient): Promise<void> {
  return qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`${PREFIX}/`) });
}
