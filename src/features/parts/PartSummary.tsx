import { Box, Button, Card, Dialog, Flex, HStack, IconButton, Link as ChakraLink, Menu, Portal, Stack, Text } from '@chakra-ui/react';
import { FactList, TitleBar, toaster } from '@team6083/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LuEllipsis, LuGitBranch, LuPencil, LuPower, LuPowerOff } from 'react-icons/lu';
import type { Part } from '../../api/partbook/generated/model';
import { partKey, usePartStatus } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { useCanWrite } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { paths } from '../../paths';
import { PartFlags, PartLink, StatusBadge, levelBadges } from '../catalog/display';
import { isManaged, ManagedBadge } from '../catalog/ManagedBadge';
import { imageSrc, PartImage } from '../catalog/PartImage';
import { useCategories } from '../catalog/reference';
import { CategoryBreadcrumb } from './CategoryBreadcrumb';
import { PartCreateDialog } from './PartCreateDialog';
import { PartEditDialog } from './PartEditForm';
import { emptyFilters, partListPath, withCategory } from './partFilters';
import { SuggestChange } from './SuggestChange';

interface Props {
  part: Part;
  /** Refetches the part, resolving to its latest data. */
  reload: () => Promise<Part | undefined>;
  /** A parameter editor of the page is open (it shows the conflict itself, so this does not repeat it). */
  parameterEditorOpen: boolean;
}

/** The top of a part page: its title and flags, the actions (edit in place, deactivate/activate) and its own fields. */
export function PartSummary({ part, reload, parameterEditorOpen }: Props) {
  const { t } = useTranslation('parts');
  const canWrite = useCanWrite('partbook');
  const { categories } = useCategories();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [creatingVariant, setCreatingVariant] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const status = usePartStatus(part.id);
  const statusLatest = useLoadLatest(partKey(part.id), reload, () => undefined, status.reset);
  const active = part.status === 'active';
  // A managed part is changed at its source; a new variant of it is a record of its own, managed here.
  const managed = isManaged(part);
  const imageUrl = imageSrc(part.effectiveImages);
  const image = part.effectiveImages?.[0];
  const imageAlt = image?.alt || part.name;

  const toggle = () => status.mutate({ version: part.version, action: active ? 'deactivate' : 'activate' }, {
    onSuccess: () => { setConfirming(false); toaster.success({ title: t(active ? 'deactivatedToast' : 'activatedToast') }); },
  });

  const facts = (
    <FactList
      items={[
        {
          label: t('category'),
          // The id while the category is unknown.
          value: categories.some((c) => c.id === part.categoryId)
            ? <CategoryBreadcrumb categories={categories} selected={part.categoryId} to={(id) => partListPath(withCategory(emptyFilters, id))} ofPart />
            : part.categoryId,
        },
        { label: t('unit'), value: part.unit ?? t('pieces') },
        { label: t('trackingMode'), value: t(`tracking.${part.trackingMode}`) },
        ...(part.variantOfId ? [{ label: t('variantOf'), value: <PartLink id={part.variantOfId} /> }] : []),
      ]}
    />
  );

  return (
    <>
      <TitleBar
        css={levelBadges} level={1} title={part.name} after={<HStack gap="2" wrap="wrap"><StatusBadge status={part.status} /><ManagedBadge record={part} link /><PartFlags part={part} /></HStack>}
        description={part.description}
        end={canWrite && (
          <HStack gap="2">
            {part.isTemplate && <Button size="sm" variant="outline" onClick={() => setCreatingVariant(true)} aria-label={t('newVariant')}><LuGitBranch /><Text as="span" hideBelow="md">{t('newVariant')}</Text></Button>}
            {managed && <SuggestChange part={part} />}
            {!managed && <>
              <Button size="sm" onClick={() => setEditing(true)} aria-label={t('common:actions.edit')}><LuPencil /><Text as="span" hideBelow="md">{t('common:actions.edit')}</Text></Button>
              <Menu.Root positioning={{ placement: 'bottom-end' }}>
                <Menu.Trigger asChild>
                  <IconButton size="sm" variant="outline" aria-label={t('common:actions.more')}><LuEllipsis /></IconButton>
                </Menu.Trigger>
                <Portal>
                  <Menu.Positioner>
                    <Menu.Content>
                      <Menu.Item value="status" colorPalette={active ? 'red' : undefined} onSelect={() => { status.reset(); setConfirming(true); }}>
                        {active ? <LuPowerOff /> : <LuPower />}{t(active ? 'common:actions.deactivate' : 'common:actions.activate')}
                      </Menu.Item>
                    </Menu.Content>
                  </Menu.Positioner>
                </Portal>
              </Menu.Root>
            </>}
          </HStack>
        )}
      />
      {!confirming && !editing && !parameterEditorOpen && <ErrorAlert error={status.error} locked={statusLatest.locked} onLoadLatest={() => void statusLatest.loadLatest()} loadingLatest={statusLatest.loading} />}
      <Card.Root>
        <Card.Body>
          {imageUrl ? (
            <Flex direction={{ base: 'column', md: 'row' }} align="flex-start" gap="4">
              <Stack gap="1" flexShrink="0" maxW="36">
                <ChakraLink href={imageUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={t('image.open', { name: imageAlt })}>
                  <PartImage images={part.effectiveImages} size="36" alt={imageAlt} />
                </ChakraLink>
                {image?.source === 'template' && <Text textStyle="xs" color="fg.muted">{t('image.fromTemplate')}</Text>}
              </Stack>
              <Box flex="1" minW="0" w="full">{facts}</Box>
            </Flex>
          ) : facts}
        </Card.Body>
      </Card.Root>
      {creatingVariant && <PartCreateDialog templatePart={part} onClose={() => setCreatingVariant(false)} onCreated={(created) => { setCreatingVariant(false); void navigate(paths.part(created.id)); }} />}
      {editing && <PartEditDialog part={part} onDone={() => setEditing(false)} reload={reload} />}
      <AppDialog open={confirming} onClose={() => { unlockConflict(partKey(part.id)); setConfirming(false); }} size="sm" title={t(active ? 'deactivateTitle' : 'activateTitle', { name: part.name })}>
        <Dialog.Body>
          <Stack gap="3">
            <Text>{t(active ? 'deactivateBody' : 'activateBody')}</Text>
            <ErrorAlert error={status.error} locked={statusLatest.locked} onLoadLatest={() => void statusLatest.loadLatest()} loadingLatest={statusLatest.loading} />
          </Stack>
        </Dialog.Body>
        <DialogFooter>
          <Button size="sm" colorPalette={active ? 'red' : undefined} loading={status.isPending} disabled={statusLatest.locked} onClick={toggle}>
            {t(active ? 'common:actions.deactivate' : 'common:actions.activate')}
          </Button>
        </DialogFooter>
      </AppDialog>
    </>
  );
}
