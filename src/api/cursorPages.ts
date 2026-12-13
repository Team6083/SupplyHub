/**
 * The paging options of a generated use…Infinite hook for a list in cursor pages (`{items, nextCursor}`):
 * `useListCompaniesInfinite(params, { query: cursorPages })`. orval leaves them to the caller.
 */
export const cursorPages = {
  initialPageParam: undefined,
  getNextPageParam: (last: { nextCursor: string | null }) => last.nextCursor ?? undefined,
};
