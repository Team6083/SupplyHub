import { Box, Flex, IconButton } from '@chakra-ui/react';
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFolderTree, LuPin } from 'react-icons/lu';
import { CategoryHeader } from './CategoryNav';
import { CategoryTree, type CategoryNavProps } from './CategoryTree';

/** Passing over the rail does not open it; leaving it does not close it at once. */
export const OPEN_DELAY = 120;
export const CLOSE_DELAY = 300;

/**
 * The unpinned tree, from the `lg` breakpoint up: a narrow rail whose panel opens over the results, on hover or by its
 * button (the only way without a mouse).
 */
export function CategoryRail({ openerRef, onPin, ...props }: CategoryNavProps & { openerRef: RefObject<HTMLButtonElement | null>; onPin: () => void }) {
  const { t } = useTranslation('parts');
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const hovered = useRef(false);
  /** Closed on purpose with the pointer on it: hovering opens it again only after the pointer has left. */
  const dismissed = useRef(false);
  /** Opened, or kept, by the button: only then does the button close it, so a click on a hovered rail does not. */
  const clicked = useRef(false);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    dismissed.current = hovered.current;
    clicked.current = false;
    setOpen(false);
  }, []);
  const holdsFocus = () => !!boxRef.current?.contains(document.activeElement);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!boxRef.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      // Not out of a field elsewhere on the page.
      if (holdsFocus() || document.activeElement === document.body) openerRef.current?.focus();
      close();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, close, openerRef]);

  // Mouse only: a tap also reports entering, and would open the panel just before its click closes it.
  const enter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovered.current = true;
    window.clearTimeout(timer.current);
    if (!open && !dismissed.current) timer.current = window.setTimeout(() => setOpen(true), OPEN_DELAY);
  };
  const leave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovered.current = false;
    dismissed.current = false;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      // Keyboard focus in the panel (the search box included) keeps it open; the focus a mouse click leaves behind does
      // not, nor does the rail's button, where Escape puts it.
      const focused = document.activeElement;
      if (!(focused?.matches(':focus-visible') && panelRef.current?.contains(focused))) close();
    }, CLOSE_DELAY);
  };

  return (
    <Box hideBelow="lg" position="relative" alignSelf="stretch" w="9" flexShrink={0} onPointerEnter={enter} onPointerLeave={leave}>
      {/* The blank page margin counts as near. It overflows to the left, which never scrolls the page. */}
      <Box position="absolute" top="0" bottom="0" right="100%" w="100vw" aria-hidden data-testid="category-rail-margin" />
      <Box
        ref={boxRef} position="sticky" top="4" zIndex="docked"
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && !hovered.current) close();
        }}
      >
        <IconButton
          ref={openerRef} size="sm" variant="outline" aria-label={t('categories.title')} title={t('categories.title')}
          aria-expanded={open} aria-controls={panelId}
          onClick={() => {
            if (open && clicked.current) return close();
            window.clearTimeout(timer.current);
            clicked.current = true;
            setOpen(true);
          }}
        >
          <LuFolderTree />
        </IconButton>
        {/* Against the rail, with no gap to cross. Hidden, not removed, so the pointer is still seen to leave it. It takes the focus of a click on its blank parts, which therefore is not a blur away. */}
        <Flex
          ref={panelRef} id={panelId} tabIndex={-1} display={open ? 'flex' : 'none'} direction="column" gap="2" p="3"
          position="absolute" top="0" left="100%" w="64" maxH="calc(100dvh - 10rem)"
          bg="bg.panel" borderWidth="1px" rounded="l3" shadow="lg"
        >
          <CategoryHeader label={t('categories.pin')} icon={<LuPin />} onClick={onPin} />
          <CategoryTree
            {...props}
            onChoose={() => {
              if (holdsFocus()) openerRef.current?.focus();
              close();
            }}
          />
        </Flex>
      </Box>
    </Box>
  );
}
