import { useState } from 'react';

/** Rows per page of every paged list. */
export const PAGE_SIZE = 25;

/** The URL parameter of a page's cursor. A list on page N has N-1 of them, one per page after the first, in order. */
export const CURSOR_PARAM = 'cursor';

/** The cursors of the pages visited after the first, from a URL (empty on the first page). */
export function readCursors(search: URLSearchParams): string[] {
  return search.getAll(CURSOR_PARAM).filter((c) => c !== '');
}

/** The same parameters with `cursors` as the page position. */
export function withCursors(params: URLSearchParams, cursors: string[]): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete(CURSOR_PARAM);
  for (const c of cursors) next.append(CURSOR_PARAM, c);
  return next;
}

/**
 * The position of a cursor-paged list that is not in the URL: the cursors of the pages visited after the first. Going
 * forward adds the next page's cursor, Previous drops the last, and a new `resetKey` (another filter, another record)
 * starts over at the first page. partbook pages by cursor, so there is no jumping to page N.
 */
export function useCursorStack(resetKey: string) {
  const [state, setState] = useState({ key: resetKey, stack: [] as string[] });
  const stack = state.key === resetKey ? state.stack : [];
  return {
    cursors: stack,
    page: stack.length + 1,
    next: (cursor: string) => setState({ key: resetKey, stack: [...stack, cursor] }),
    previous: () => setState({ key: resetKey, stack: stack.slice(0, -1) }),
  };
}
