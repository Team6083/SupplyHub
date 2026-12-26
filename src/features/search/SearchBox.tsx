import { Box, Input, InputGroup, Kbd } from '@chakra-ui/react';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { LuSearch } from 'react-icons/lu';

/** The input of the global search; `hint` shows the key that focuses it. */
export function SearchBox({ value, onChange, hint, ref }: { value: string; onChange: (value: string) => void; hint?: boolean; ref?: Ref<HTMLInputElement> }) {
  const { t } = useTranslation();
  return (
    <Box role="search">
      <InputGroup startElement={<LuSearch />} endElement={hint ? <Kbd hideBelow="md">/</Kbd> : undefined}>
        <Input ref={ref} type="search" maxLength={200} value={value} onChange={(e) => onChange(e.currentTarget.value)} placeholder={t('search.box')} aria-label={t('search.box')} />
      </InputGroup>
    </Box>
  );
}
