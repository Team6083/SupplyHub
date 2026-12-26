import { Dialog, Stack } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppDialog } from '../../components/ui/dialog';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { SearchBox } from './SearchBox';
import { SearchResults } from './SearchResults';

/** The search over the current page, so a half-filled form is not lost. */
export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <AppDialog open={open} onClose={onClose} title={t('search.title')}>
      <Dialog.Body pb="6">
        <SearchContent />
      </Dialog.Body>
    </AppDialog>
  );
}

/** Mounted with the dialog's content: the text starts empty each time and nothing is searched while it is closed. */
function SearchContent() {
  const [text, setText] = useState('');
  const q = useDebouncedValue(text, 300);
  return (
    <Stack gap="4">
      <SearchBox value={text} onChange={setText} />
      {q.trim() && <SearchResults q={q} />}
    </Stack>
  );
}
