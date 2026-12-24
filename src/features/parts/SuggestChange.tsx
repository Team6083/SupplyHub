import { Button, Dialog, HStack, Spinner, Text } from '@chakra-ui/react';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFilePen } from 'react-icons/lu';
import type { Part } from '../../api/partbook/generated/model';
import { AppDialog } from '../../components/ui/dialog';
import { githubFile, githubSource } from '../../lib/githubSource';
import { sourceFileUrl } from '../../lib/sourceFileUrl';
import { useExternalSource } from '../catalog/reference';

function LoadFailed() {
  const { t } = useTranslation('parts');
  return <Dialog.Body><Text role="alert">{t('suggest.appNotLoaded')}</Text></Dialog.Body>;
}

// The form and the libraries it needs (YAML, diff) are loaded when first asked for.
const SuggestForm = lazy(() => import('./SuggestForm').catch(() => ({ default: LoadFailed })));

/**
 * For a managed part whose source is on GitHub: a button that opens an edit form whose result is a change to the
 * source file, to be taken to git. Nothing is written to the backend. Nothing for any other part.
 */
export function SuggestChange({ part }: { part: Part }) {
  const { t } = useTranslation('parts');
  const source = useExternalSource(part.managedBy?.source);
  const [open, setOpen] = useState(false);
  const managedBy = part.managedBy;
  const github = githubSource(source.data?.url);
  const file = github && managedBy ? githubFile(github, managedBy.path) : undefined;
  const fileUrl = managedBy ? sourceFileUrl(source.data?.url, managedBy.path) : undefined;
  if (!managedBy || !github || !file || !fileUrl) return null;
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} aria-label={t('suggest.button')}>
        <LuFilePen /><Text as="span" hideBelow="md">{t('suggest.button')}</Text>
      </Button>
      <AppDialog open={open} onClose={() => setOpen(false)} title={t('suggest.button')} size="lg">
        <Suspense fallback={<Dialog.Body><HStack justify="center" py="6"><Spinner /></HStack></Dialog.Body>}>
          <SuggestForm part={part} managedBy={managedBy} file={file} fileUrl={fileUrl} subfolderPossible={github.ref.includes('/')} />
        </Suspense>
      </AppDialog>
    </>
  );
}
