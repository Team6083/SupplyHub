import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="menu"], [role="listbox"], [role="combobox"]';

/** Closed dialogs and popovers can stay in the DOM, hidden. */
const dialogOpen = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some((el) => !el.closest('[hidden], [data-state="closed"]'));

/**
 * The global search as the frame offers it, by button and by `/` or Ctrl/Cmd+K: a page's own box (`pageBox`) is focused,
 * elsewhere the search dialog opens. Following a link closes the dialog.
 */
export function useSearchLauncher(offered: boolean) {
  const pageBox = useRef<HTMLInputElement>(null);
  const { key } = useLocation();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  // Another location closes it for good, so that Back does not open it again (adjusting state while rendering).
  if (openedAt !== null && openedAt !== key) setOpenedAt(null);

  const launch = useCallback(() => {
    const box = pageBox.current;
    if (box) {
      box.focus();
      box.select();
    } else setOpenedAt(key);
  }, [key]);

  useEffect(() => {
    if (!offered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey) return;
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey;
      const ctrlK = e.key?.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !e.shiftKey;
      if (!slash && !ctrlK) return;
      if (slash && e.target instanceof Element && e.target.closest(TYPING)) return;
      if (dialogOpen()) return;
      e.preventDefault();
      launch();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [offered, launch]);

  return { pageBox, launch, open: openedAt === key, close: () => setOpenedAt(null) };
}
