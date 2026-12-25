import { toaster } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { useMatchVendors, useReloadBatch, useReloadItems } from '../../api/procurementHub/batches';
import { batchKey } from '../../api/procurementHub/recordKeys';
import { errorMessage } from '../../api/errors';
import { useLoadLatest } from '../../api/useLoadLatest';
import { isVersionConflict } from '../../api/versioned';

/**
 * Links the batch's items to vendors added to the list after the items were written, and says what was linked. A version
 * conflict is not a toast: the caller shows it with Load latest, which refetches the batch and its items.
 */
export function useVendorMatch(batchId: string) {
  const { t } = useTranslation('batches');
  const match = useMatchVendors(batchId);
  const reloadBatch = useReloadBatch(batchId);
  const reloadItems = useReloadItems(batchId);
  const { locked, loading, loadLatest } = useLoadLatest(
    batchKey(batchId),
    async () => {
      const [batch, items] = await Promise.all([reloadBatch(), reloadItems()]);
      return items && batch;
    },
    () => undefined,
    match.reset,
  );
  const run = (version: number) => match.mutate({ version }, {
    onSuccess: ({ linked, unmatchedCount }) => {
      const count = linked.reduce((n, v) => n + v.count, 0);
      const description = [
        linked.map((v) => t('matchVendors.vendor', { name: v.vendorName, count: v.count })).join(', '),
        unmatchedCount > 0 ? t('matchVendors.unmatched', { count: unmatchedCount }) : '',
      ].filter(Boolean).join(' · ');
      if (count > 0) toaster.success({ title: t('matchVendors.linked', { count }), description });
      else toaster.info({ title: t('matchVendors.none'), description });
    },
    onError: (err) => {
      if (!isVersionConflict(err)) toaster.error({ title: t('matchVendors.failed'), description: errorMessage(t, err) });
    },
  });
  /** The conflict to show: this action's own, while it still locks the batch. */
  const conflict = locked && isVersionConflict(match.error) ? match.error : null;
  return { run, pending: match.isPending, conflict, locked, loading, loadLatest };
}
