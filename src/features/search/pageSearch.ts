import { createContext, type RefObject } from 'react';

/** The frame's handle on a page's own search box: the page puts its input here, and the search shortcuts focus it. */
export const PageSearchContext = createContext<RefObject<HTMLInputElement | null> | null>(null);
