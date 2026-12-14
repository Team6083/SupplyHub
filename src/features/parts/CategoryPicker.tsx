import { Combobox, Field, Portal, useFilter, useListCollection } from '@chakra-ui/react';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Category } from '../../api/partbook/generated/model';
import { categoryPath, categoryTree } from './categories';

interface Props {
  label: string;
  categories: readonly Category[];
  /** The chosen category's id, "" for none. */
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  /** Lets the choice be cleared (filters). */
  clearable?: boolean;
  errorText?: string;
  helperText?: string;
  required?: boolean;
  disabled?: boolean;
  onBlur?: () => void;
}

/**
 * Picks a category by searching: every category is an option shown as its full path ("Fasteners / Screws / Machine
 * screws") and typing any part of any segment narrows the list.
 */
export function CategoryPicker({ label, categories, value, onChange, placeholder, clearable, errorText, helperText, required, disabled, onBlur }: Props) {
  const { t } = useTranslation();
  const { contains } = useFilter({ sensitivity: 'base' });
  const items = useMemo(
    () => categoryTree(categories).map(({ category }) => ({ value: category.id, label: categoryPath(categories, category.id) })),
    [categories],
  );
  const { collection, filter, set } = useListCollection({ initialItems: items, filter: contains });
  // The categories load after the first render, and can change.
  useEffect(() => set(items), [items, set]);
  return (
    <Field.Root invalid={!!errorText} required={required} disabled={disabled}>
      <Combobox.Root
        collection={collection}
        value={value ? [value] : []}
        openOnClick
        disabled={disabled}
        onInputValueChange={(e) => { if (e.reason === 'input-change') filter(e.inputValue); }}
        onValueChange={(e) => onChange(e.value[0] ?? '')}
        onOpenChange={(e) => { if (!e.open) { filter(''); onBlur?.(); } }}
        invalid={!!errorText}
      >
        <Combobox.Label>
          {label}
          {required && <Field.RequiredIndicator />}
        </Combobox.Label>
        <Combobox.Control>
          <Combobox.Input placeholder={placeholder} />
          <Combobox.IndicatorGroup>
            {clearable && <Combobox.ClearTrigger />}
            <Combobox.Trigger />
          </Combobox.IndicatorGroup>
        </Combobox.Control>
        <Portal>
          <Combobox.Positioner>
            <Combobox.Content>
              <Combobox.Empty>{t('noMatches')}</Combobox.Empty>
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
      {helperText && <Field.HelperText>{helperText}</Field.HelperText>}
      {errorText && <Field.ErrorText>{errorText}</Field.ErrorText>}
    </Field.Root>
  );
}
