import { Button, Dialog, Stack, Text } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BatchItem as Item } from '../../api/procurementHub/batches';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { NeededByInput } from './NeededByInput';

interface Props {
  /** The item being changed, as the dialog was opened with it or Load latest brought it; null closes the dialog. */
  item: Item | null;
  loading: boolean;
  error: unknown;
  locked: boolean;
  onLoadLatest: () => void;
  loadingLatest: boolean;
  onClose: () => void;
  onConfirm: (neededBy: string | null) => void;
}

function Inner({ item, loading, error, locked, onLoadLatest, loadingLatest, onConfirm }: Omit<Props, 'item' | 'onClose'> & { item: Item }) {
  const { t } = useTranslation('batches');
  const [value, setValue] = useState(item.neededBy ?? '');
  // Load latest brings another version of the item: its date replaces what was typed.
  const [filled, setFilled] = useState(item.version);
  if (filled !== item.version) {
    setFilled(item.version);
    setValue(item.neededBy ?? '');
  }
  return (
    <>
      <Dialog.Body>
        <form id="needed-by-form" onSubmit={(e) => { e.preventDefault(); onConfirm(value || null); }}>
          <Stack gap="3">
            <Text>{`#${item.seqNo} ${item.name}`}</Text>
            <FormField label={t('item.neededBy')} helperText={t('neededBy.emptyHelp')}>
              <NeededByInput value={value} onChange={setValue} />
            </FormField>
            <ErrorAlert error={error} locked={locked} onLoadLatest={onLoadLatest} loadingLatest={loadingLatest} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="needed-by-form" loading={loading} disabled={locked}>{t('common:actions.save')}</Button>
      </DialogFooter>
    </>
  );
}

export function NeededByModal({ item, onClose, ...rest }: Props) {
  const { t } = useTranslation('batches');
  return (
    <AppDialog open={!!item} onClose={onClose} title={t('item.editNeededBy')} size="sm">
      {item && <Inner item={item} {...rest} />}
    </AppDialog>
  );
}
