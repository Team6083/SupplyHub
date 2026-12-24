import { Alert, Button, Dialog, Field, Stack, Text } from '@chakra-ui/react';
import { useState, type ReactNode } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { DialogFooter } from '../../components/ui/dialog';
import { FileError } from '../../lib/yamlEdit';
import { SuggestReview } from './SuggestReview';
import type { SuggestTarget } from './suggestTarget';

interface Props<V extends FieldValues, T> {
  target: SuggestTarget;
  /** The file as read. */
  text: string;
  form: UseFormReturn<V, unknown, T>;
  /** The file says something else than the app shows. */
  stale: boolean;
  /** The file with the form's values; throws a FileError when they cannot be written into it. */
  edit: (values: T) => string;
  children: ReactNode;
}

/** The form, filled from the file, and the step that reviews what it changes. */
export function SuggestEditor<V extends FieldValues, T>({ target, text, form, stale, edit, children }: Props<V, T>) {
  const { t } = useTranslation('parts');
  const [review, setReview] = useState<{ after: string } | { error: FileError['code'] }>();

  const submit = form.handleSubmit((values) => {
    try {
      setReview({ after: edit(values) });
    } catch (error) {
      setReview({ error: error instanceof FileError ? error.code : 'unsafe' });
    }
  });

  if (review && 'after' in review) {
    return (
      <SuggestReview
        path={target.managedBy.path} fileKey={target.managedBy.key} before={text} after={review.after}
        editUrl={target.file.editUrl} subfolderPossible={target.subfolderPossible} onBack={() => setReview(undefined)}
      />
    );
  }
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <Text textStyle="sm" color="fg.muted">{t('suggest.intro')}</Text>
          {stale && (
            <Alert.Root status="info">
              <Alert.Indicator />
              <Alert.Content><Alert.Description>{t('suggest.notLive')}</Alert.Description></Alert.Content>
            </Alert.Root>
          )}
          {children}
          {review && (
            <Field.Root invalid>
              <Field.ErrorText role="alert">{t(`suggest.fileErrors.${review.error}`)}</Field.ErrorText>
            </Field.Root>
          )}
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit">{t('suggest.review')}</Button></DialogFooter>
    </form>
  );
}
