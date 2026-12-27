import { Input, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Part } from '../../api/partbook/generated/model';
import { FormField } from '../../components/ui/field';
import { useCategories, useCategoryTemplates, usePartLookup, useTemplates, useUnits } from '../catalog/reference';
import { SuggestEditor } from '../catalog/SuggestEditor';
import { SuggestLoader, type Read } from '../catalog/SuggestLoader';
import type { SuggestTarget } from '../catalog/suggestTarget';
import { ParameterInput } from './ParameterInput';
import { PartFields } from './PartFields';
import { editPartFile, readPartFile, type FilePart } from './partFile';
import { partSchema, type ParamInput, type PartValues } from './partForm';
import { byKey, differsFromApp, fileInputs, fileValues, sourceCategories, suggestedPart } from './partSuggestion';

interface Props {
  part: Part;
  target: SuggestTarget;
}

/** The form of a part's own fields and parameters, filled from its file. */
export default function SuggestForm({ part, target }: Props) {
  const categories = useCategories();
  const templates = useTemplates();
  const units = useUnits();
  const { key } = target.managedBy;
  const read = useCallback((text: string): Read<FilePart> => {
    const record = readPartFile(text);
    return record.key === key ? { record } : { problem: 'wrongKey' };
  }, [key]);
  return (
    <SuggestLoader target={target} read={read} needs={[categories, templates, units]}>
      {(current, text) => <Editor part={part} target={target} current={current} text={text} />}
    </SuggestLoader>
  );
}

function Editor({ part, target, current, text }: Props & { current: FilePart; text: string }) {
  const { t } = useTranslation('parts');
  const { source } = target.managedBy;
  const { categories } = useCategories();
  const { templates, byId } = useTemplates();
  const { units } = useUnits();
  const form = useForm<PartValues>({ resolver: zodResolver(partSchema), defaultValues: fileValues(current) });
  const [inputs, setInputs] = useState(() => fileInputs(current));
  // Decided once: the app's data refetching in the background must not move the note under the user.
  const [stale] = useState(() => differsFromApp(current, part, { categories, templates, units }));

  const ours = useMemo(() => sourceCategories(categories, source, current.category), [categories, source, current.category]);
  const byTemplateKey = useMemo(() => byKey(templates, source), [templates, source]);
  const chosen = useWatch({ control: form.control, name: 'categoryId' });
  const isTemplate = useWatch({ control: form.control, name: 'isTemplate' });
  const { rows } = useCategoryTemplates(byKey(categories, source).get(chosen)?.id);
  const templatePart = usePartLookup(current.variantOf ? part.variantOfId : null).data;

  // A variant takes values only for what its template part lists, a template part for none of those it lists itself.
  const offered = current.variantOf
    ? (templatePart?.variantParameters ?? []).flatMap((id) => byId.get(id) ?? [])
    : rows.map((r) => r.template);
  const listed = new Set(isTemplate ? current.variantParameters : []);
  const keys = [...new Set([
    ...offered.flatMap((tpl) => (tpl.managedBy?.source === source && !listed.has(tpl.managedBy.key) ? [tpl.managedBy.key] : [])),
    ...current.parameters.map((p) => p.template),
    // A value typed for another category's parameter stays.
    ...Object.keys(inputs).filter((k) => inputs[k]!.value.trim() && !listed.has(k)),
  ])];

  const inherited = (templateId: string | undefined) => {
    const p = templatePart?.parameters.find((x) => x.templateId === templateId);
    return p ? `${p.value}${p.unit ? ` ${p.unit}` : ''}` : undefined;
  };

  return (
    <SuggestEditor
      target={target} text={text} form={form} stale={stale}
      edit={(values) => editPartFile(text, suggestedPart(current, values, inputs, byTemplateKey))}
    >
      <PartFields form={form} categories={ours} categoryLocked={current.variantOf !== null} categoryNote={t('suggest.categoryNote')} noImage />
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
    </SuggestEditor>
  );
}
