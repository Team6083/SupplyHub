import { Button, Group, Input, Separator, Stack } from '@chakra-ui/react';
import { useState, type ClipboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField } from '../../components/ui/field';
import { safeHttpUrl } from '../../lib/safeHttpUrl';
import { PartSuggestions } from '../catalog/PartSuggestions';
import type { useProductFill } from './useProductFill';

interface Props {
  fill: ReturnType<typeof useProductFill>;
  lookupEnabled: boolean;
  catalog: boolean;
  onPaste: (e: ClipboardEvent<HTMLInputElement>) => void;
}

/** The first step of a new item: one box that searches the parts catalog, looks a product up, or both. */
export function ProductFinder({ fill, lookupEnabled, catalog, onPaste }: Props) {
  const { t } = useTranslation('batches');
  const [query, setQuery] = useState('');
  const texts = !catalog
    ? { label: t('lookup.queryLabel'), help: t('lookup.queryHelp'), placeholder: t('lookup.queryPlaceholder') }
    : lookupEnabled
      ? { label: t('find.bothLabel'), help: t('find.bothHelp'), placeholder: t('find.bothPlaceholder') }
      : { label: t('find.label'), help: t('find.help'), placeholder: t('find.placeholder') };
  const input = (
    <Input flex="1" value={query} placeholder={texts.placeholder} autoComplete="off"
      onChange={(e) => { fill.pick.cancel(); setQuery(e.currentTarget.value); }}
      onPaste={onPaste}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        // With suggestions on screen, a typed part name is not taken for a SKU.
        if (lookupEnabled && (!catalog || safeHttpUrl(query.trim()))) void fill.runLookup(query);
      }} />
  );
  return (
    <Stack gap="1">
      <FormField label={texts.label} helperText={texts.help}>
        {lookupEnabled ? (
          <Group attached w="full">
            {input}
            <Button type="button" size="sm" h="auto" alignSelf="stretch" variant="outline" loading={fill.busy} onClick={() => void fill.runLookup(query)}>{t('lookup.action')}</Button>
          </Group>
        ) : input}
      </FormField>
      {catalog && <PartSuggestions query={query} pick={fill.pick} />}
      <Button type="button" size="sm" variant="ghost" alignSelf="start" ms="-2" onClick={fill.fillManually}>{t('lookup.manual')}</Button>
      <Separator mt="2" />
    </Stack>
  );
}
