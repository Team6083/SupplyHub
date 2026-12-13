import { Input } from '@chakra-ui/react';
import { useId, useMemo, type ComponentProps } from 'react';

/** The currency codes the browser knows (ISO 4217), as suggestions; the input is free, partbook only checks the shape. */
function knownCurrencies(): string[] {
  try {
    return Intl.supportedValuesOf('currency');
  } catch {
    return [];
  }
}

type Props = Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'list'> & {
  value: string;
  onChange: (value: string) => void;
};

/** A free input for a currency code (three uppercase letters, uppercased as typed) with the known codes as suggestions. */
export function CurrencyInput({ value, onChange, ...rest }: Props) {
  const listId = useId();
  const codes = useMemo(() => knownCurrencies(), []);
  return (
    <>
      <Input
        {...rest}
        list={listId}
        value={value}
        maxLength={3}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(e.currentTarget.value.toUpperCase())}
      />
      <datalist id={listId}>
        {codes.map((c) => <option key={c} value={c} />)}
      </datalist>
    </>
  );
}
