import { Button, Dialog, HStack, Spinner, Text } from '@chakra-ui/react';
import { lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFilePen } from 'react-icons/lu';
import type { ManagedBy } from '../../api/partbook/generated/model';
import { AppDialog } from '../../components/ui/dialog';
import { useSuggestTargets, type SuggestTarget } from './suggestTarget';

function LoadFailed() {
  const { t } = useTranslation('parts');
  return <Dialog.Body><Text role="alert">{t('suggest.appNotLoaded')}</Text></Dialog.Body>;
}

/** A form of the dialog, loaded with the libraries it needs (YAML, diff) when first asked for. */
export const lazyForm = <P extends object>(load: () => Promise<{ default: ComponentType<P> }>) =>
  lazy(() => load().catch(() => ({ default: LoadFailed as ComponentType<P> })));

export function SuggestDialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation('parts');
  return (
    <AppDialog open={open} onClose={onClose} title={t('suggest.button')} size="lg">
      <Suspense fallback={<Dialog.Body><HStack justify="center" py="6"><Spinner /></HStack></Dialog.Body>}>{children}</Suspense>
    </AppDialog>
  );
}

/**
 * For a managed record whose source is on GitHub: a button that opens an edit form whose result is a change to the
 * source file, to be taken to git. Nothing is written to the backend. Nothing for any other record.
 */
export function SuggestButton({ managedBy, children }: { managedBy: ManagedBy | null | undefined; children: (target: SuggestTarget) => ReactNode }) {
  const { t } = useTranslation('parts');
  const target = useSuggestTargets([managedBy])(managedBy);
  const [open, setOpen] = useState(false);
  if (!target) return null;
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} aria-label={t('suggest.button')}>
        <LuFilePen /><Text as="span" hideBelow="md">{t('suggest.button')}</Text>
      </Button>
      <SuggestDialog open={open} onClose={() => setOpen(false)}>{children(target)}</SuggestDialog>
    </>
  );
}
