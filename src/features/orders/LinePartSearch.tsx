import { Input, Stack } from '@chakra-ui/react';
import { useState } from 'react';
import { useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormField } from '../../components/ui/field';
import { FillStatus } from '../catalog/FillStatus';
import { OverwritePrompt } from '../catalog/OverwritePrompt';
import { PickNotes } from '../catalog/PickNotes';
import { CompanyPartSuggestions } from '../catalog/PartSuggestions';
import type { useLinePartFill } from './useLinePartFill';

interface Props {
  /** The company of the order's vendor: only its supplier parts are offered. */
  companyId: string;
  fill: ReturnType<typeof useLinePartFill>;
  form: UseFormReturn<{ teamId: string; name: string; sku: string; quantity: string; price: string }>;
}

/** The search of a new line: the vendor's parts in the catalog, and how filling the line from the chosen one went. */
export function LinePartSearch({ companyId, fill, form }: Props) {
  const { t } = useTranslation('purchasing');
  const [query, setQuery] = useState('');
  const sku = useWatch({ control: form.control, name: 'sku' });
  const price = useWatch({ control: form.control, name: 'price' });
  return (
    <Stack gap="1">
      <FormField label={t('line.find')} helperText={t('line.findHelp')}>
        <Input value={query} placeholder={t('line.findPlaceholder')} autoComplete="off" onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      </FormField>
      <CompanyPartSuggestions companyId={companyId} query={query} onPick={(s) => {
        setQuery('');
        void fill.choose(s);
      }} />
      <FillStatus state={fill.status} priceMissing={!price.trim()} />
      {fill.conflictFields.length > 0 && (
        <OverwritePrompt
          message={t('line.overwritePrompt', { fields: fill.conflictFields.map((f) => t(`line.${f}`)).join(', ') })}
          overwrite={t('batches:lookup.overwrite')} keep={t('batches:lookup.keep')} onOverwrite={fill.overwrite} onKeep={fill.keep}
        />
      )}
      <PickNotes picked={fill.picked} sku={sku} />
    </Stack>
  );
}
