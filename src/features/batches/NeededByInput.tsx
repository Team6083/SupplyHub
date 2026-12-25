import { Group, IconButton, Input } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { LuX } from 'react-icons/lu';

/** An optional date (`YYYY-MM-DD`, "" for none) with a clear button, since not every browser's date field has one. */
export function NeededByInput({ value, onChange, onBlur }: { value: string; onChange: (value: string) => void; onBlur?: () => void }) {
  const { t } = useTranslation('batches');
  return (
    <Group attached w="full">
      <Input flex="1" type="date" value={value} onChange={(e) => onChange(e.currentTarget.value)} onBlur={onBlur} />
      {value && (
        <IconButton type="button" size="sm" h="auto" alignSelf="stretch" variant="outline" aria-label={t('neededBy.clear')} onClick={() => onChange('')}>
          <LuX />
        </IconButton>
      )}
    </Group>
  );
}
