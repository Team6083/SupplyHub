import { Box, Button, Input, Separator, Stack, Text } from '@chakra-ui/react';
import { useRef, useState, type ClipboardEvent } from 'react';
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
  const box = useRef<HTMLInputElement>(null);
  // A part is being read, or one of its suppliers is being chosen: nothing else is searched meanwhile.
  const supplierStep = fill.pick.choice.status === 'loading' || fill.pick.choice.status === 'choose';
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
      <FormField label={texts.label} helperText={supplierStep ? undefined : texts.help}>
        <Input ref={box} value={query} placeholder={texts.placeholder} autoComplete="off"
          onChange={(e) => { fill.pick.cancel(); setQuery(e.currentTarget.value); }}
          onPaste={onPaste}
          onKeyDown={(e) => {
            // Enter while an input method is composing only picks its characters.
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            // With matches listed or on their way, a typed part name is not taken for a SKU.
            if (lookupEnabled && !supplierStep && (isUrl || (parts.length === 0 && !loading))) void fill.runLookup(query);
          }} />
      </FormField>
      {catalog && (
        <PartSuggestions query={query} pick={fill.pick} onBack={() => {
          // The button goes away with the click.
          box.current?.focus();
          fill.pick.cancel();
        }} />
      )}
      {/* It comes with what the catalog has to say, not before. */}
      {lookupEnabled && text && !isUrl && !loading && !supplierStep && (
        <Button type="button" size="sm" variant="outline" h="auto" py="1.5" justifyContent="flex-start" textAlign="start" whiteSpace="normal"
          onClick={() => void fill.runLookup(query)}>
          <LuGlobe />
          <Box minW="0" overflowWrap="anywhere">
            <Text>{t('lookup.searchStores', { text })}</Text>
            <Text textStyle="xs" color="fg.muted" fontWeight="normal">{t('lookup.searchStoresHint')}</Text>
          </Box>
        </Button>
      )}
      <Button type="button" size="sm" variant="ghost" alignSelf="start" ms="-3.5" onClick={fill.fillManually}>{t('lookup.manual')}</Button>
      <Separator mt="2" />
    </Stack>
  );
}
