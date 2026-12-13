import { Input } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useListCompanies } from '../../api/partbook/generated/endpoints';
import { FormField } from '../../components/ui/field';
import { SelectField } from '../../components/ui/select';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useCompanyLookup } from './reference';

interface Props {
  label: string;
  /** Only manufacturers or only suppliers can be chosen. */
  role: 'manufacturer' | 'supplier';
  value: string;
  onChange: (id: string) => void;
  errorText?: string;
  required?: boolean;
}

/**
 * Picks a company by searching its name or alias: a search box narrows the choices, which are listed in a select
 * (a phone opens its own picker). The chosen company stays listed whatever the search says.
 */
export function CompanyPicker({ label, role, value, onChange, errorText, required }: Props) {
  const { t } = useTranslation('parts');
  const [text, setText] = useState('');
  const q = useDebouncedValue(text.trim(), 250);
  const list = useListCompanies({ q: q || undefined, ...(role === 'manufacturer' ? { isManufacturer: true } : { isSupplier: true }), limit: 50 });
  const chosen = useCompanyLookup(value || undefined);
  const options = (list.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }));
  if (value && !options.some((o) => o.value === value)) options.unshift({ value, label: chosen.data?.name ?? value });
  return (
    <>
      <FormField label={t('companySearch', { label })}>
        <Input value={text} onChange={(e) => setText(e.currentTarget.value)} placeholder={t('companySearchPlaceholder')} />
      </FormField>
      <SelectField
        label={label} required={required} value={value} onChange={onChange} errorText={errorText}
        placeholder={list.isPending ? t('common:loading') : t('chooseCompany')} options={options}
        helperText={list.data && options.length === 0 ? t('noCompanyMatches') : undefined}
      />
    </>
  );
}
