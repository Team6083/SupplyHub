import { Alert, Button, Dialog, Field, HStack, Input, Link, Spinner, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LuExternalLink } from 'react-icons/lu';
import type { ManagedBy, Part } from '../../api/partbook/generated/model';
import { ErrorAlert } from '../../components/ErrorAlert';
import { DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import type { GithubFile } from '../../lib/githubSource';
import { useCategories, useCategoryTemplates, usePartLookup, useTemplates, useUnits } from '../catalog/reference';
import { ParameterInput } from './ParameterInput';
import { PartFields } from './PartFields';
import { editPartFile, PartFileError, readPartFile, type FilePart } from './partFile';
import { partSchema, type ParamInput, type PartValues } from './partForm';
import { byKey, differsFromApp, fileInputs, fileValues, sourceCategories, suggestedPart } from './partSuggestion';
import { SuggestReview } from './SuggestReview';
import { useSourceFile } from './useSourceFile';

interface Props {
  part: Part;
  managedBy: ManagedBy;
  file: GithubFile;
  /** The file's page on the source's site. */
  fileUrl: string;
  /** The source's ref has a slash, so it could also be a folder of the repository. */
  subfolderPossible: boolean;
}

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

function Waiting() {
  const { t } = useTranslation();
  return (
    <Dialog.Body>
      <HStack justify="center" py="6" gap="3"><Spinner /><Text>{t('loading')}</Text></HStack>
    </Dialog.Body>
  );
}

/** Loads the part's file and what is needed to show it, then the form. */
export default function SuggestForm(props: Props) {
  const { t } = useTranslation('parts');
  const source = useSourceFile(props.file.rawUrl);
  const categories = useCategories();
  const templates = useTemplates();
  const units = useUnits();

  const read = useMemo(() => {
    if (source.data === undefined) return undefined;
    try {
      return { part: readPartFile(source.data), text: source.data };
    } catch (error) {
      return { error: error instanceof PartFileError ? error.code : ('syntax' as const) };
    }
  }, [source.data]);

  if (source.isError && !source.isFetching) return <Problem fileUrl={props.fileUrl} onRetry={() => void source.refetch()}>{t('suggest.unreadable')}</Problem>;
  const failed = [categories, templates, units].find((q) => q.isError);
  if (failed) {
    return (
      <>
        <Dialog.Body><ErrorAlert error={failed.error} /></Dialog.Body>
        <DialogFooter><Button size="sm" onClick={() => void failed.refetch()}>{t('common:actions.retry')}</Button></DialogFooter>
      </>
    );
  }
  if (!read || categories.isPending || templates.isPending || units.isPending) return <Waiting />;
  if (read.error !== undefined) return <Problem fileUrl={props.fileUrl}>{t(`suggest.fileErrors.${read.error}`)}</Problem>;
  if (read.part.key !== props.managedBy.key) return <Problem fileUrl={props.fileUrl}>{t('suggest.wrongKey')}</Problem>;
  return <Editor {...props} current={read.part} text={read.text} />;
}

/** The form, filled from the file, and the step that reviews what it changes. */
function Editor({ part, managedBy, file, subfolderPossible, current, text }: Props & { current: FilePart; text: string }) {
  const { t } = useTranslation('parts');
  const { categories } = useCategories();
  const { templates } = useTemplates();
  const { units } = useUnits();
  const form = useForm<PartValues>({ resolver: zodResolver(partSchema), defaultValues: fileValues(current) });
  const [inputs, setInputs] = useState(() => fileInputs(current));
  const [review, setReview] = useState<{ after: string } | { error: PartFileError['code'] }>();
  // Decided once: the app's data refetching in the background must not move the note under the user.
  const [stale] = useState(() => differsFromApp(current, part, { categories, templates, units }));

  const ours = useMemo(() => sourceCategories(categories, managedBy.source, current.category), [categories, managedBy.source, current.category]);
  const byTemplateKey = useMemo(() => byKey(templates, managedBy.source), [templates, managedBy.source]);
  const chosen = useWatch({ control: form.control, name: 'categoryId' });
  const { rows } = useCategoryTemplates(byKey(categories, managedBy.source).get(chosen)?.id);
  const templatePart = usePartLookup(current.variantOf ? part.variantOfId : null).data;

  const keys = [...new Set([
    ...rows.flatMap((r) => (r.template.managedBy?.source === managedBy.source ? [r.template.managedBy.key] : [])),
    ...current.parameters.map((p) => p.template),
    // A value typed for another category's parameter stays.
    ...Object.keys(inputs).filter((k) => inputs[k]!.value.trim()),
  ])];

  const submit = form.handleSubmit((values) => {
    try {
      setReview({ after: editPartFile(text, suggestedPart(current, values, inputs, byTemplateKey)) });
    } catch (error) {
      setReview({ error: error instanceof PartFileError ? error.code : 'unsafe' });
    }
  });

  if (review && 'after' in review) {
    return (
      <SuggestReview
        path={managedBy.path} fileKey={current.key} before={text} after={review.after} editUrl={file.editUrl}
        subfolderPossible={subfolderPossible} onBack={() => setReview(undefined)}
      />
    );
  }

  const inherited = (templateId: string | undefined) => {
    const p = templatePart?.parameters.find((x) => x.templateId === templateId);
    return p ? `${p.value}${p.unit ? ` ${p.unit}` : ''}` : undefined;
  };

  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <Text textStyle="sm" color="fg.muted">{t('suggest.intro')}</Text>
          {stale && (
            <Alert.Root status="info">
              <Alert.Indicator />
              <Alert.Content><Alert.Description>{t('suggest.notLive')}</Alert.Description></Alert.Content>
            </Alert.Root>
          )}
          <PartFields form={form} categories={ours} categoryLocked={current.variantOf !== null} categoryNote={t('suggest.categoryNote')} />
          {keys.length > 0 && (
            <Stack gap="3" role="group" aria-label={t('parameters')}>
              <Stack gap="1">
                <Text textStyle="sm" fontWeight="medium">{t('parameters')}</Text>
                <Text textStyle="xs" color="fg.muted">{t('suggest.parametersNote')}</Text>
              </Stack>
              {keys.map((key) => {
                const template = byTemplateKey.get(key);
                const value: ParamInput = inputs[key] ?? { value: '', unit: '' };
                const onChange = (next: ParamInput) => setInputs((all) => ({ ...all, [key]: next }));
                return template ? (
                  <ParameterInput key={key} template={template} units={units} value={value} onChange={onChange} placeholder={inherited(template.id)} />
                ) : (
                  <FormField key={key} label={key} helperText={value.unit ? `${t('suggest.unknownTemplate')} ${t('unitValue', { unit: value.unit })}` : t('suggest.unknownTemplate')}>
                    <Input value={value.value} maxLength={200} onChange={(e) => onChange({ ...value, value: e.currentTarget.value })} />
                  </FormField>
                );
              })}
            </Stack>
          )}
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
