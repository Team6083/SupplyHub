import { Button, Dialog, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { fieldIssueText } from '../../api/errors';
import type { Part } from '../../api/partbook/generated/model';
import { useCreatePart } from '../../api/partbook/mutations';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { useServerFieldErrors } from '../../components/ui/form';
import { useCategoryTemplates, useUnits } from '../catalog/reference';
import { ParameterInput } from './ParameterInput';
import { PartFields } from './PartFields';
import { createBody, parameterField, partField, partSchema, partValues, type ParamInput, type PartValues } from './partForm';

interface Props {
  /** The template part to make a variant of; its category is kept. */
  templatePart?: Part | null;
  onClose: () => void;
  /** Called with the new part. */
  onCreated: (part: Part) => void;
}

/**
 * The dialog for creating a part, or a variant of a template part. A variant also asks for the category's required
 * parameters that the template part has no value for; all other parameters are set on the part's page afterwards.
 */
export function PartCreateDialog({ templatePart, onClose, onCreated }: Props) {
  const { t } = useTranslation('parts');
  return (
    <AppDialog open onClose={onClose} title={templatePart ? t('newVariantOf', { name: templatePart.name }) : t('newPart')} size="lg">
      <PartCreateForm templatePart={templatePart} onCreated={onCreated} />
    </AppDialog>
  );
}

function PartCreateForm({ templatePart, onCreated }: Pick<Props, 'templatePart' | 'onCreated'>) {
  const { t } = useTranslation('parts');
  const create = useCreatePart();
  const form = useForm<PartValues>({
    resolver: zodResolver(partSchema),
    // A variant keeps its template part's category and unit, and is a part of its own.
    defaultValues: partValues(null, templatePart ? { categoryId: templatePart.categoryId, unit: templatePart.unit ?? '', trackingMode: templatePart.trackingMode } : {}),
  });
  const rest = useServerFieldErrors(form, create.error, partField);
  // Not `missingParameters`: the API reports none for a template part. Without the templates (yet), nothing is asked.
  const { rows } = useCategoryTemplates(templatePart?.categoryId);
  const { units } = useUnits();
  const has = new Set(templatePart?.effectiveParameters.map((e) => e.templateId));
  const asked = rows.filter((r) => r.required && !has.has(r.template.id)).map((r) => r.template);
  // By template id, apart from the rows: what was typed stays however the templates load.
  const [inputs, setInputs] = useState<Record<string, ParamInput>>({});
  const paramErrors: Record<string, string> = {};
  const otherIssues = rest.filter((issue) => {
    const id = parameterField(issue.field, create.variables?.parameters);
    if (!id || !asked.some((a) => a.id === id)) return true;
    paramErrors[id] ??= fieldIssueText(t, issue);
    return false;
  });
  const submit = form.handleSubmit((v) => {
    create.mutate(createBody(v, templatePart?.id, asked.map((template) => ({ template, input: inputs[template.id] }))), {
      onSuccess: (part) => {
        toaster.success({ title: t('createdToast') });
        onCreated(part);
      },
    });
  });
  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <PartFields form={form} categoryLocked={!!templatePart} categoryHelp={t('categoryLockedNew')}>
            {/* Near the top: at the end they would be out of sight. */}
            {asked.length > 0 && (
              <Stack gap="3" role="group" aria-label={t('parameters')}>
                <Stack gap="1">
                  <Text textStyle="sm" fontWeight="medium">{t('parameters')}</Text>
                  <Text textStyle="xs" color="fg.muted">{t('variantParametersNote')}</Text>
                </Stack>
                {asked.map((template) => (
                  <ParameterInput
                    key={template.id} template={template} units={units} value={inputs[template.id] ?? { value: '', unit: '' }}
                    onChange={(next) => setInputs((all) => ({ ...all, [template.id]: next }))} errorText={paramErrors[template.id]}
                  />
                ))}
              </Stack>
            )}
          </PartFields>
          <ErrorAlert error={create.error} issues={otherIssues} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={create.isPending}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}
