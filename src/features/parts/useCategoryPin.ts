import { useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/** Where the choice to dock the category tree beside the results is kept (a preference of this browser, not part of a search). */
export const CATEGORY_SIDEBAR_KEY = 'sh.categorySidebar';

/** Pinned unless this browser says otherwise; without storage, or with anything else in it, pinned. */
function storedPinned(): boolean {
  try {
    return window.localStorage.getItem(CATEGORY_SIDEBAR_KEY) !== 'unpinned';
  } catch {
    return true;
  }
}

/** Whether the category tree is docked (from `lg` up), and the two buttons that change it, each taking the focus after the other. */
export function useCategoryPin() {
  const [pinned, setPinned] = useState(storedPinned);
  const openerRef = useRef<HTMLButtonElement>(null);
  const unpinRef = useRef<HTMLButtonElement>(null);
  const remember = (next: boolean) => {
    setPinned(next);
    try {
      window.localStorage.setItem(CATEGORY_SIDEBAR_KEY, next ? 'pinned' : 'unpinned');
    } catch {
      /* no storage: the choice lasts until the page is left */
    }
  };
  // Each button can only take the focus once it shows.
  const change = (next: boolean, focus: RefObject<HTMLButtonElement | null>) => {
    flushSync(() => remember(next));
    focus.current?.focus();
  };
  return {
    pinned,
    openerRef,
    unpinRef,
    pin: () => change(true, unpinRef),
    unpin: () => change(false, openerRef),
  };
}
