import { Box, Button } from '@chakra-ui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { BatchItem as Item } from '../../api/procurementHub/batches';
import type { Batch } from '../../api/procurementHub/types';
import { canReview, type Caller } from './rules';

interface Props {
  batch: Batch;
  caller: Caller;
  /** Pending items among the selected rows: only these can be decided. */
  selected: Item[];
  /** The last decision's error, shown beside the buttons. */
  alert?: ReactNode;
  approving: boolean;
  /** Reviews are locked by a version conflict: nothing is approved until Load latest. */
  locked: boolean;
  onApprove: (items: Item[]) => void;
  /** Opens the comment dialog. */
  onDecide: (decision: 'return' | 'reject', items: Item[]) => void;
}

/**
 * The review decisions for the picked rows, shown in the items' SelectionBar: approve, return or reject the
 * selected pending items. No buttons for a caller who cannot review or when no pending item is picked.
 */
export function ReviewBar({ batch, caller, selected, alert, approving, locked, onApprove, onDecide }: Props) {
  const { t } = useTranslation('batches');
  return (
    <>
      {alert && <Box w="full">{alert}</Box>}
      {canReview(batch, caller) && selected.length > 0 && (
        <>
          <Button size="sm" variant="outline" colorPalette="red" onClick={() => onDecide('reject', selected)}>{t('review.reject')}</Button>
          <Button size="sm" variant="outline" onClick={() => onDecide('return', selected)}>{t('review.return')}</Button>
          <Button size="sm" loading={approving} disabled={locked} onClick={() => onApprove(selected)}>{t('review.approve')}</Button>
        </>
      )}
    </>
  );
}
