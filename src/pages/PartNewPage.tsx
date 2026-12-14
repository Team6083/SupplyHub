import { Alert, Button, Card, HStack, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { TitleBar, toaster } from '@team6083/ui';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { fieldIssueText } from '../api/errors';
import { useCreatePart } from '../api/partbook/mutations';
import type { ParameterValueInput, Part } from '../api/partbook/generated/model';
import { ErrorAlert } from '../components/ErrorAlert';
import { PageSkeleton } from '../components/PageStates';
import { NoCatalogAccess } from '../features/catalog/NoCatalogAccess';
import { LoadError } from './NotFound';
import { useServerFieldErrors } from '../components/ui/form';
import { paths } from '../paths';
import { ParameterInput } from '../features/parts/ParameterInput';
import { PartFields } from '../features/parts/PartFields';
import { createBody, parameterBodies, parameterOfField, partField, partSchema, partValues, type ParamInput, type PartValues } from '../features/parts/partForm';
import { RequireMaintainer } from '../features/catalog/RequireMaintainer';
import { useCategoryTemplates, useUnits } from '../features/catalog/reference';
import { usePartLookup } from '../features/catalog/reference';

const EMPTY: ParamInput = { value: '', unit: '' };

/** The inherited value of a template on a variant's template part, as a placeholder. */
function inheritedText(part: Part | undefined, templateId: string): string | undefined {
  const p = part?.effectiveParameters.find((e) => e.templateId === templateId);
  return p ? `${p.value}${p.unit ? ` ${p.unit}` : ''}` : undefined;
}

/** Create a part (/parts/new, `?variantOf=<id>` for a variant of a template part), for maintainers. */
export function PartNewPage() {
  const [search] = useSearchParams();
  const variantOf = search.get('variantOf') ?? '';
  const template = usePartLookup(variantOf || undefined);
  if (variantOf && template.isPending) return <PageSkeleton />;
  if (variantOf && (template.error || !template.data)) return <LoadError error={template.error} noAccess={<NoCatalogAccess />} />;
  return (
    <RequireMaintainer backTo={paths.parts}>
      <NewPart templatePart={template.data} />
    </RequireMaintainer>
  );
}

function NewPart({ templatePart }: { templatePart: Part | undefined }) {
  const { t } = useTranslation('parts');
  const navigate = useNavigate();
  const create = useCreatePart();
  const { units } = useUnits();
  const form = useForm<PartValues>({
    resolver: zodResolver(partSchema),
    // A variant keeps its template part's category and unit, and is a part of its own.
    defaultValues: partValues(null, templatePart ? { categoryId: templatePart.categoryId, unit: templatePart.unit ?? '', trackingMode: templatePart.trackingMode } : {}),
  });
  const categoryId = useWatch({ control: form.control, name: 'categoryId' });
  const { rows, isPending: rowsPending } = useCategoryTemplates(categoryId || undefined);
  const [inputs, setInputs] = useState<Record<string, ParamInput>>({});
  const [sent, setSent] = useState<ParameterValueInput[]>([]);
  const rest = useServerFieldErrors(form, create.error, partField);

  // Field errors about a parameter go next to it; the others stay in the form's alert.
  const { paramErrors, alertIssues } = useMemo(() => {
    const byTemplate: Record<string, string> = {};
    const others = rest.filter((issue) => {
      const id = parameterOfField(issue.field, sent);
      if (id === undefined) return true;
      byTemplate[id] ??= issue.code;
      return false;
    });
    return { paramErrors: byTemplate, alertIssues: others };
  }, [rest, sent]);

  const submit = form.handleSubmit((v) => {
    const parameters = parameterBodies(rows.map((r) => r.template), inputs);
    setSent(parameters);
    create.mutate(createBody(v, parameters, templatePart?.id), {
      onSuccess: (part) => {
        toaster.success({ title: t('createdToast') });
        void navigate(paths.part(part.id));
      },
    });
  });

  return (
    <Stack gap="6">
      <TitleBar level={1} title={templatePart ? t('newVariantOf', { name: templatePart.name }) : t('newPart')} />
      <form onSubmit={submit} noValidate aria-label={t('newPart')}>
        <Stack gap="6">
          <Card.Root>
            <Card.Body>
              <PartFields form={form} categoryLocked={!!templatePart} />
            </Card.Body>
          </Card.Root>
          {categoryId && (
            <Card.Root>
              <Card.Header><TitleBar level={3} title={t('parameters')} /></Card.Header>
              <Card.Body>
                <Stack gap="3">
                  <Text textStyle="sm" color="fg.muted">{t('parametersHelp')}</Text>
                  {rowsPending && <Text color="fg.muted">{t('common:loading')}</Text>}
                  {!rowsPending && rows.length === 0 && <Text color="fg.muted">{t('noCategoryParameters')}</Text>}
                  {rows.map(({ template, required }) => (
                    <ParameterInput
                      key={template.id} template={template} units={units} required={required}
                      value={inputs[template.id] ?? EMPTY}
                      onChange={(v) => setInputs((prev) => ({ ...prev, [template.id]: v }))}
                      placeholder={inheritedText(templatePart, template.id)}
                      errorText={paramErrors[template.id] ? fieldIssueText(t, { field: '', code: paramErrors[template.id]!, message: '' }) : undefined}
                    />
                  ))}
                </Stack>
              </Card.Body>
            </Card.Root>
          )}
          <ErrorAlert error={create.error} issues={alertIssues} />
          {templatePart && (
            <Alert.Root status="info"><Alert.Indicator /><Alert.Content><Alert.Description>{t('variantHelp')}</Alert.Description></Alert.Content></Alert.Root>
          )}
          <HStack gap="2" justify="end">
            <Button size="sm" variant="outline" type="button" onClick={() => void navigate(templatePart ? paths.part(templatePart.id) : paths.parts)}>{t('common:actions.cancel')}</Button>
            <Button size="sm" type="submit" loading={create.isPending}>{t('common:actions.save')}</Button>
          </HStack>
        </Stack>
      </form>
    </Stack>
  );
}
