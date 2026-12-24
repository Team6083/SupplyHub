import { Box, Button, CloseButton, Drawer, Flex, HStack, IconButton, Portal, Text } from '@chakra-ui/react';
import { useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFolderTree, LuPanelLeftClose } from 'react-icons/lu';
import { CategoryTree, type CategoryNavProps } from './CategoryTree';

/** The title over the tree on a wide screen, with the button that docks or undocks it. */
export function CategoryHeader({ label, icon, onClick, ref }: { label: string; icon: ReactNode; onClick: () => void; ref?: Ref<HTMLButtonElement> }) {
  const { t } = useTranslation('parts');
  return (
    <HStack justify="space-between" flexShrink={0} ps="0.5">
      <Text textStyle="sm" fontWeight="semibold">{t('categories.title')}</Text>
      <IconButton ref={ref} size="xs" variant="ghost" aria-label={label} title={label} onClick={onClick}>{icon}</IconButton>
    </HStack>
  );
}

/** The category tree beside the results, from the `lg` breakpoint up, while pinned; it stays on screen and scrolls by itself. Its height leaves room for the footer, which would otherwise push it off the top at the end of the page. */
export function CategorySidebar({ unpinRef, onUnpin, ...props }: CategoryNavProps & { unpinRef: Ref<HTMLButtonElement>; onUnpin: () => void }) {
  const { t } = useTranslation('parts');
  return (
    <Flex hideBelow="lg" direction="column" gap="2" w="56" flexShrink={0} position="sticky" top="4" maxH="calc(100dvh - 7rem)">
      <CategoryHeader ref={unpinRef} label={t('categories.unpin')} icon={<LuPanelLeftClose />} onClick={onUnpin} />
      <CategoryTree {...props} />
    </Flex>
  );
}

/** Below `lg` the same tree is in a drawer, which closes once a category is chosen. */
export function CategoryDrawer(props: CategoryNavProps) {
  const { t } = useTranslation('parts');
  const [open, setOpen] = useState(false);
  return (
    <Box hideFrom="lg">
      <Drawer.Root size="xs" placement="start" open={open} onOpenChange={(e) => setOpen(e.open)} lazyMount unmountOnExit>
        <Drawer.Trigger asChild>
          <Button size="sm" variant="outline"><LuFolderTree />{t('categories.title')}</Button>
        </Drawer.Trigger>
        <Portal>
          <Drawer.Backdrop />
          <Drawer.Positioner>
            <Drawer.Content>
              <Drawer.Header>
                <Drawer.Title>{t('categories.title')}</Drawer.Title>
              </Drawer.Header>
              <Drawer.Body display="flex" flexDirection="column" minH="0" overflow="hidden">
                <CategoryTree {...props} onChoose={() => setOpen(false)} />
              </Drawer.Body>
              <Drawer.CloseTrigger asChild>
                <CloseButton size="sm" />
              </Drawer.CloseTrigger>
            </Drawer.Content>
          </Drawer.Positioner>
        </Portal>
      </Drawer.Root>
    </Box>
  );
}
