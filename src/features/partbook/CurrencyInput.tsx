import { Combobox, createListCollection, Portal } from '@chakra-ui/react';
import { useMemo } from 'react';

/** The currency codes the browser knows (ISO 4217), as suggestions; the input is free, partbook only checks the shape. */
function knownCurrencies(): string[] {
  try {
    return Intl.supportedValuesOf('currency');
  } catch {
    return [];
  }
}

interface Props {
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
}

/** A free input for a currency code (three uppercase letters, uppercased as typed) with the known codes as suggestions. */
export function CurrencyInput({ name, value, onChange, onBlur, placeholder }: Props) {
  const codes = useMemo(() => knownCurrencies(), []);
  const collection = useMemo(
    () => createListCollection({ items: codes.filter((c) => c.startsWith(value)).map((c) => ({ value: c, label: c })) }),
    [codes, value],
  );
  return (
    <Combobox.Root
      collection={collection}
      allowCustomValue
      openOnClick
      inputValue={value}
      onInputValueChange={(e) => onChange(e.inputValue.toUpperCase().slice(0, 3))}
      onValueChange={(e) => onChange(e.value[0] ?? '')}
      onOpenChange={(e) => { if (!e.open) onBlur?.(); }}
    >
      <Combobox.Control>
        <Combobox.Input name={name} placeholder={placeholder} autoCapitalize="characters" spellCheck={false} />
        <Combobox.IndicatorGroup>
          <Combobox.ClearTrigger />
          <Combobox.Trigger />
        </Combobox.IndicatorGroup>
      </Combobox.Control>
      <Portal>
        <Combobox.Positioner>
          <Combobox.Content>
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
  );
}
