import { Box, Button, HStack, Stack, Text } from '@chakra-ui/react';
import { Tooltip } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPencil, LuTrash2 } from 'react-icons/lu';
import { useNavigate } from 'react-router';
import { useDeleteBatch, useReloadBatch, useSubmitProposal } from '../../api/procurementHub/batches';
import type { Batch } from '../../api/procurementHub/types';
import { batchKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ReasonModal } from '../../components/ReasonModal';
import { paths } from '../../paths';

/**
 * The proposer's buttons on their proposal draft: edit it, delete it (confirmed) or submit it as a proposal, the one
 * solid button. `itemCount` is the number of items that count (undefined while loading); a draft needs one to be submitted.
 */
export function ProposalDraftActions({ batch, itemCount, onEdit }: { batch: Batch; itemCount: number | undefined; onEdit: () => void }) {
  const { t } = useTranslation('batches');
  const navigate = useNavigate();
  // The open dialog and the batch it works from: the one on screen when it opened, then what Load latest brought.
  const [dialog, setDialog] = useState<{ kind: 'submit' | 'delete'; base: Batch } | null>(null);
  const active = dialog?.kind;
  const submit = useSubmitProposal(batch.id);
  const remove = useDeleteBatch(batch.id);
  const noItems = itemCount === 0;
  const reload = useReloadBatch(batch.id);
  const { locked, loading, loadLatest } = useLoadLatest(batchKey(batch.id), reload, (latest) => setDialog((d) => d && { ...d, base: latest }), () => {
    submit.reset();
    remove.reset();
  });
  useUnlockOnLeave(batchKey(batch.id));
  const latestProps = { locked, loadingLatest: loading, onLoadLatest: () => void loadLatest() };
  // Closing the dialog releases a conflict lock.
  const close = () => { unlockConflict(batchKey(batch.id)); setDialog(null); submit.reset(); remove.reset(); };

  return (
    <>
      <Stack gap="1" align="flex-end">
        <HStack gap="2" wrap="wrap" justify="flex-end">
          {/* Icons only on a phone, where three labels would run into the title. */}
          <Button size="sm" variant="outline" aria-label={t('edit.button')} onClick={onEdit}>
            <LuPencil />
            <Box as="span" hideBelow="md">{t('edit.button')}</Box>
          </Button>
          <Button size="sm" variant="subtle" colorPalette="red" aria-label={t('draft.delete')} onClick={() => setDialog({ kind: 'delete', base: batch })}>
            <LuTrash2 />
            <Box as="span" hideBelow="md">{t('draft.delete')}</Box>
          </Button>
          <Tooltip content={t('draft.noItems')} disabled={!noItems}>
            <Box as="span" display="inline-block" tabIndex={noItems ? 0 : undefined}>
              <Button size="sm" disabled={noItems} onClick={() => setDialog({ kind: 'submit', base: batch })}>{t('draft.submit')}</Button>
            </Box>
          </Tooltip>
        </HStack>
        {noItems && <Text textStyle="sm" color="fg.muted">{t('draft.noItems')}</Text>}
      </Stack>
      {active === 'submit' && (
        <ReasonModal
          open
          title={t('draft.submit')}
          body={t('draft.submitConfirm')}
          confirmLabel={t('draft.submit')}
          loading={submit.isPending}
          error={submit.error}
          {...latestProps}
          onClose={close}
          onConfirm={() => dialog && submit.mutate({ version: dialog.base.version }, { onSuccess: close })}
        />
      )}
      {active === 'delete' && (
        <ReasonModal
          open
          title={t('draft.delete')}
          body={t('draft.deleteConfirm')}
          confirmLabel={t('draft.delete')}
          danger
          loading={remove.isPending}
          error={remove.error}
          {...latestProps}
          onClose={close}
          onConfirm={() => dialog && remove.mutate(dialog.base.version, { onSuccess: () => void navigate(paths.batches) })}
        />
      )}
    </>
  );
}
