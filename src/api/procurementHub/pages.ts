import type { Requests } from './client';
import type { Page } from './types';

/** Every page of a list, for the short lists that are used whole (a picker, the deliveries of one order). */
export async function allPages<T>(api: Requests, path: string, query: Record<string, string>, signal: AbortSignal): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.get<Page<T>>(path, { query: { ...query, cursor, limit: 100 }, signal });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}
