import { Alert, Button, Dialog, HStack, Link, Spinner, Text } from '@chakra-ui/react';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuExternalLink } from 'react-icons/lu';
import { ErrorAlert } from '../../components/ErrorAlert';
import { DialogFooter } from '../../components/ui/dialog';
import { FileError } from '../../lib/yamlEdit';
import type { SuggestTarget } from './suggestTarget';
import { useSourceFile } from './useSourceFile';

function Problem({ children, fileUrl, onRetry }: { children: ReactNode; fileUrl: string; onRetry?: () => void }) {
  const { t } = useTranslation('parts');
  return (
    <>
      <Dialog.Body>
        <Alert.Root status="error" role="alert">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{children}</Alert.Description>
            <Link href={fileUrl} target="_blank" rel="noopener noreferrer" textStyle="sm">{t('suggest.openFile')}<LuExternalLink /></Link>
          </Alert.Content>
        </Alert.Root>
      </Dialog.Body>
      <DialogFooter>{onRetry && <Button size="sm" onClick={onRetry}>{t('common:actions.retry')}</Button>}</DialogFooter>
    </>
  );
}

/** A query of the app's data that a form needs. */
interface Needed {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

/** The record found in a file, or why this file does not give it. */
export type Read<R> = { record: R } | { problem: 'wrongKey' | 'notInFile' };

interface Props<R> {
  target: SuggestTarget;
  /** Reads the record from the file's text; throws a FileError for a file that cannot be edited. Keep it stable. */
  read: (text: string) => Read<R>;
  needs?: Needed[];
  children: (record: R, text: string) => ReactNode;
}

/** Loads the record's file and what is needed to show it, then the form. */
export function SuggestLoader<R>({ target, read, needs = [], children }: Props<R>) {
  const { t } = useTranslation('parts');
  const source = useSourceFile(target.file.rawUrl);

  const result = useMemo(() => {
    if (source.data === undefined) return undefined;
    try {
      return { ...read(source.data), text: source.data };
    } catch (error) {
      return { error: error instanceof FileError ? error.code : ('syntax' as const) };
    }
  }, [source.data, read]);

  if (source.isError && !source.isFetching) return <Problem fileUrl={target.fileUrl} onRetry={() => void source.refetch()}>{t('suggest.unreadable')}</Problem>;
  const failed = needs.find((q) => q.isError);
  if (failed) {
    return (
      <>
        <Dialog.Body><ErrorAlert error={failed.error} /></Dialog.Body>
        <DialogFooter><Button size="sm" onClick={() => void failed.refetch()}>{t('common:actions.retry')}</Button></DialogFooter>
      </>
    );
  }
  if (!result || needs.some((q) => q.isPending)) {
    return (
      <Dialog.Body>
        <HStack justify="center" py="6" gap="3"><Spinner /><Text>{t('common:loading')}</Text></HStack>
      </Dialog.Body>
    );
  }
  if ('error' in result) return <Problem fileUrl={target.fileUrl}>{t(`suggest.fileErrors.${result.error}`)}</Problem>;
  if ('problem' in result) return <Problem fileUrl={target.fileUrl}>{t(`suggest.${result.problem}`)}</Problem>;
  return children(result.record, result.text);
}
