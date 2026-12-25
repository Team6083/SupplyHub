import { Input, Stack } from '@chakra-ui/react';
import { useRef, useState } from 'react';
import { useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { SupplierPartListItem } from '../../api/partbook/generated/model';
import { useMeta } from '../../api/procurementHub/meta';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import { FormField } from '../../components/ui/field';
import { lookupSupplierPart } from '../batches/productLookup';
import { OverwritePrompt } from '../catalog/OverwritePrompt';
import { packSize } from '../catalog/partDetails';
import { PickNotes, type Picked } from '../catalog/PickNotes';
import { CompanyPartSuggestions } from '../catalog/PartSuggestions';

interface LineValues {
  teamId: string;
  name: string;
  sku: string;
  quantity: string;
  price: string;
}

interface Props {
  /** The company of the order's vendor: only its supplier parts are offered. */
  companyId: string;
  currency: string;
  form: UseFormReturn<LineValues>;
}

/**
 * Fills a new line from the parts catalog. Name and SKU come from the chosen supplier part, asking before they replace
 * something typed; the unit price comes from the product lookup when it is in the order's currency.
 */
export function LinePartSearch({ companyId, currency, form }: Props) {
  const { t } = useTranslation('purchasing');
  const api = useHubApi();
  const lookupEnabled = useMeta().data?.lookupEnabled === true;
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [conflicts, setConflicts] = useState<{ name?: string; sku?: string }>({});
  const sku = useWatch({ control: form.control, name: 'sku' });
  // What the last choice put in the form: the next one may replace that without asking.
  const filled = useRef<{ name?: string; sku?: string; price?: string }>({});
  const seq = useRef(0);

  const set = (field: 'name' | 'sku' | 'price', value: string) => {
    filled.current[field] = value;
    form.setValue(field, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  };
  const choose = async (s: SupplierPartListItem) => {
    const mine = ++seq.current;
    setQuery('');
    // A price that was looked up for the previous choice is not this product's.
    if (filled.current.price && form.getValues('price') === filled.current.price) set('price', '');
    const asked: { name?: string; sku?: string } = {};
    const next = { name: s.part?.name ?? '', sku: s.sku ?? '' };
    for (const field of ['name', 'sku'] as const) {
      const current = form.getValues(field).trim();
      if (current === next[field]) continue;
      if (!current || current === filled.current[field]) set(field, next[field]);
      else if (next[field]) asked[field] = next[field];
    }
    setConflicts(asked);
    setPicked({ sku: next.sku, pack: packSize(s, null), noSupplier: false });
    if (!lookupEnabled) return;
    const r = await lookupSupplierPart(api, s);
    if (mine !== seq.current || r?.unitPrice?.currency !== currency || form.getValues('price').trim()) return;
    set('price', r.unitPrice.amount);
  };
  const fields = (['name', 'sku'] as const).filter((f) => conflicts[f] !== undefined);

  return (
    <Stack gap="1">
      <FormField label={t('line.find')} helperText={t('line.findHelp')}>
        <Input value={query} placeholder={t('line.findPlaceholder')} autoComplete="off" onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      </FormField>
      <CompanyPartSuggestions companyId={companyId} query={query} onPick={(s) => void choose(s)} />
      {fields.length > 0 && (
        <OverwritePrompt
          message={t('line.overwritePrompt', { fields: fields.map((f) => t(`line.${f}`)).join(', ') })}
          overwrite={t('batches:lookup.overwrite')} keep={t('batches:lookup.keep')}
          onOverwrite={() => {
            for (const f of fields) set(f, conflicts[f]!);
            setConflicts({});
          }}
          onKeep={() => setConflicts({})}
        />
      )}
      <PickNotes picked={picked} sku={sku} />
    </Stack>
  );
}
