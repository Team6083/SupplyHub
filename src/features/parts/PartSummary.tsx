import { Button, Card, Dialog, HStack, Stack, Text } from '@chakra-ui/react';
import { FactList, TitleBar, toaster } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuGitBranch, LuPencil, LuPower, LuPowerOff } from 'react-icons/lu';
import type { Part } from '../../api/partbook/generated/model';
import { partKey, usePartStatus } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { useCanWrite } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { RouteButton } from '../../components/RouteLinks';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { paths } from '../../paths';
import { PartFlags, PartLink, StatusBadge } from '../catalog/display';
import { useCategories } from '../catalog/reference';
import { categoryPath } from './categories';
import { PartEditForm } from './PartEditForm';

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
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const status = usePartStatus(part.id);
  const statusLatest = useLoadLatest(partKey(part.id), reload, () => undefined, status.reset);
  const active = part.status === 'active';

  const toggle = () => status.mutate({ version: part.version, action: active ? 'deactivate' : 'activate' }, {
    onSuccess: () => { setConfirming(false); toaster.success({ title: t(active ? 'deactivatedToast' : 'activatedToast') }); },
  });

  return (
    <>
      <TitleBar
        level={1} title={part.name} after={<HStack gap="2" wrap="wrap"><StatusBadge status={part.status} /><PartFlags part={part} /></HStack>}
        description={part.description}
        end={canWrite && !editing && (
          <HStack gap="2" wrap="wrap">
            {part.isTemplate && <RouteButton variant="outline" to={paths.newVariant(part.id)}><LuGitBranch />{t('newVariant')}</RouteButton>}
            <Button variant="outline" onClick={() => setEditing(true)}><LuPencil />{t('common:actions.edit')}</Button>
            <Button variant="outline" onClick={() => { status.reset(); setConfirming(true); }}>
              {active ? <LuPowerOff /> : <LuPower />}{t(active ? 'common:actions.deactivate' : 'common:actions.activate')}
            </Button>
          </HStack>
        )}
      />
      {!confirming && !editing && !parameterEditorOpen && <ErrorAlert error={status.error} locked={statusLatest.locked} onLoadLatest={() => void statusLatest.loadLatest()} loadingLatest={statusLatest.loading} />}
      <Card.Root>
        <Card.Body>
          {editing ? (
            <PartEditForm part={part} onDone={() => setEditing(false)} reload={reload} />
          ) : (
            <FactList
              items={[
                { label: t('category'), value: categoryPath(categories, part.categoryId) || part.categoryId },
                { label: t('unit'), value: part.unit ?? t('pieces') },
                { label: t('trackingMode'), value: t(`tracking.${part.trackingMode}`) },
                ...(part.variantOfId ? [{ label: t('variantOf'), value: <PartLink id={part.variantOfId} /> }] : []),
              ]}
            />
          )}
        </Card.Body>
      </Card.Root>
      <AppDialog open={confirming} onClose={() => { unlockConflict(partKey(part.id)); setConfirming(false); }} size="sm" title={t(active ? 'deactivateTitle' : 'activateTitle', { name: part.name })}>
        <Dialog.Body>
          <Stack gap="3">
            <Text>{t(active ? 'deactivateBody' : 'activateBody')}</Text>
            <ErrorAlert error={status.error} locked={statusLatest.locked} onLoadLatest={() => void statusLatest.loadLatest()} loadingLatest={statusLatest.loading} />
          </Stack>
        </Dialog.Body>
        <DialogFooter>
          <Button colorPalette={active ? 'red' : undefined} loading={status.isPending} disabled={statusLatest.locked} onClick={toggle}>
            {t(active ? 'common:actions.deactivate' : 'common:actions.activate')}
          </Button>
        </DialogFooter>
      </AppDialog>
    </>
  );
}
