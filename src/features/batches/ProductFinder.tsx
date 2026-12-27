import { Box, Button, Input, Separator, Stack, Text } from '@chakra-ui/react';
import { useState, type ClipboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { LuGlobe } from 'react-icons/lu';
import { FormField } from '../../components/ui/field';
import { safeHttpUrl } from '../../lib/safeHttpUrl';
import { PartSuggestions } from '../catalog/PartSuggestions';
import { usePartSuggestions } from '../catalog/usePartSearch';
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
  const text = query.trim();
  const isUrl = !!safeHttpUrl(text);
  // The search that the list below shows (one request for both); nothing is asked without access.
  const { parts, loading } = usePartSuggestions(catalog ? query : '');
  return (
    <Stack gap="1">
      <FormField label={texts.label} helperText={texts.help}>
        <Input value={query} placeholder={texts.placeholder} autoComplete="off"
          onChange={(e) => { fill.pick.cancel(); setQuery(e.currentTarget.value); }}
          onPaste={onPaste}
          onKeyDown={(e) => {
            // Enter while an input method is composing only picks its characters.
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            // With matches listed or on their way, a typed part name is not taken for a SKU.
            if (lookupEnabled && (isUrl || (parts.length === 0 && !loading))) void fill.runLookup(query);
          }} />
      </FormField>
      {catalog && <PartSuggestions query={query} pick={fill.pick} />}
      {/* It comes with what the catalog has to say, not before. */}
      {lookupEnabled && text && !isUrl && !loading && (
        <Button type="button" size="sm" variant="outline" h="auto" py="1.5" justifyContent="flex-start" textAlign="start" whiteSpace="normal"
          onClick={() => void fill.runLookup(query)}>
          <LuGlobe />
          <Box minW="0" overflowWrap="anywhere">
            <Text>{t('lookup.searchStores', { text })}</Text>
            <Text textStyle="xs" color="fg.muted" fontWeight="normal">{t('lookup.searchStoresHint')}</Text>
          </Box>
        </Button>
      )}
      <Button type="button" size="sm" variant="ghost" alignSelf="start" ms="-2" onClick={fill.fillManually}>{t('lookup.manual')}</Button>
      <Separator mt="2" />
    </Stack>
  );
}
