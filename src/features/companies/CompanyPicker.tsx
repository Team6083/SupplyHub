import { Combobox, createListCollection, Field, Portal } from '@chakra-ui/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useListCompanies } from '../../api/partbook/generated/endpoints';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useCompanyLookup } from '../catalog/reference';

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
 * Picks a company by searching its name or alias. Typing narrows the list on the server; the chosen company stays
 * listed whatever the search says.
 */
export function CompanyPicker({ label, role, value, onChange, errorText, required }: Props) {
  const { t } = useTranslation('parts');
  const [text, setText] = useState('');
  const q = useDebouncedValue(text.trim(), 250);
  const list = useListCompanies({ q: q || undefined, ...(role === 'manufacturer' ? { isManufacturer: true } : { isSupplier: true }), limit: 50 });
  const chosen = useCompanyLookup(value || undefined);
  const collection = useMemo(() => {
    const items = (list.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }));
    if (value && !items.some((o) => o.value === value)) items.unshift({ value, label: chosen.data?.name ?? value });
    return createListCollection({ items });
  }, [list.data, value, chosen.data]);
  return (
    <Field.Root invalid={!!errorText} required={required}>
      <Combobox.Root
        collection={collection}
        value={value ? [value] : []}
        openOnClick
        // Typing searches; choosing an item only puts its name in the input.
        onInputValueChange={(e) => { if (e.reason === 'input-change') setText(e.inputValue); }}
        onValueChange={(e) => onChange(e.value[0] ?? '')}
        invalid={!!errorText}
      >
        <Combobox.Label>
          {label}
          {required && <Field.RequiredIndicator />}
        </Combobox.Label>
        <Combobox.Control>
          <Combobox.Input maxLength={200} placeholder={t('chooseCompany')} />
          <Combobox.IndicatorGroup>
            <Combobox.ClearTrigger />
            <Combobox.Trigger />
          </Combobox.IndicatorGroup>
        </Combobox.Control>
        <Portal>
          <Combobox.Positioner>
            <Combobox.Content>
              <Combobox.Empty>{list.isPending ? t('common:loading') : t('noCompanyMatches')}</Combobox.Empty>
              {collection.items.map((item) => (
                <Combobox.Item key={item.value} item={item}>
                  {item.label}
                  <Combobox.ItemIndicator />
                </Combobox.Item>
              ))}
            </Combobox.Content>
          </Combobox.Positioner>
        </Portal>
      </Combobox.Root>
      {errorText && <Field.ErrorText>{errorText}</Field.ErrorText>}
    </Field.Root>
  );
}
