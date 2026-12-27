import { Box, Button, HStack, Spinner, Stack, Text } from '@chakra-ui/react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { LuArrowLeft } from 'react-icons/lu';
import type { PartEffectiveImage, PartListItem, SupplierPartListItem } from '../../api/partbook/generated/model';
import { packSize, type CatalogOffer } from './partDetails';
import { hasImages, WithThumbnail } from './PartImage';
import { useCompanyPartSuggestions, usePartSuggestions, type usePartPick } from './usePartSearch';

interface Option {
  key: string;
  title: string;
  detail: string;
  /** A part's images, for its thumbnail. */
  images?: PartEffectiveImage[];
  onSelect: () => void;
}

/** Listed in the flow of the page, not portalled: a modal dialog would hide a portalled list from assistive technology. */
function OptionList({ label, options }: { label: string; options: Option[] }) {
  if (options.length === 0) return null;
  const thumbnails = hasImages(options.map((o) => o.images));
  return (
    <Box as="ul" aria-label={label} listStyleType="none" borderWidth="1px" rounded="md" maxH="16rem" overflowY="auto" p="1">
      {options.map((o) => (
        <li key={o.key}>
          <Button type="button" size="sm" variant="ghost" w="full" h="auto" py="1.5" justifyContent="flex-start" textAlign="start" whiteSpace="normal" onClick={o.onSelect}>
            <WithThumbnail images={o.images} slot={thumbnails} align="center">
              <Box minW="0" overflowWrap="anywhere">
                <Text>{o.title}</Text>
                {o.detail && <Text textStyle="xs" color="fg.muted" fontWeight="normal">{o.detail}</Text>}
              </Box>
            </WithThumbnail>
          </Button>
        </li>
      ))}
    </Box>
  );
}

/**
 * How the search is going: `searching` the catalog, or `loading` what was chosen from it. While either runs it looks like
 * the list that replaces it; what it says is inset like the options. `prompt` asks the user for a choice, as a heading in line with the field labels.
 */
function SearchStatus({ searching, loading = false, error, none, prompt }: { searching: boolean; loading?: boolean; error: boolean; none: boolean; prompt?: string }) {
  const { t } = useTranslation();
  const busy = !prompt && !error && (searching || loading);
  const text = prompt || (error ? t('partSearch.error') : searching ? t('partSearch.searching') : loading ? t('loading') : none ? t('partSearch.none') : '');
  // Always there, so that what appears in it is announced; out of the layout while it has nothing to say.
  return (
    <Box role="status" srOnly={!text || undefined} textStyle="sm" color={prompt ? 'fg' : error ? 'fg.warning' : 'fg.muted'}>
      {busy ? (
        <Box borderWidth="1px" rounded="md" p="1">
          {/* The box of an option, its transparent border included. */}
          <HStack gap="2" px="3.5" py="1.5" borderWidth="1px" borderColor="transparent">
            <Spinner size="xs" aria-hidden />
            <Text>{text}</Text>
          </HStack>
        </Box>
      ) : text && <Text px={prompt ? undefined : '5'}>{text}</Text>}
    </Box>
  );
}

/** What tells parts with alike names apart: who makes it under which number, else its description. */
export const partDetail = (p: PartListItem) => (p.manufacturerParts ?? []).map((m) => `${m.mpn} (${m.company.name})`).join(', ') || p.description;

const join = (...values: (string | null | undefined | false)[]) => values.filter(Boolean).join(' · ');

/**
 * Parts matching `query`; for a part with several supplier parts, those to choose from take their place, and `onBack`
 * leads back to the parts.
 */
export function PartSuggestions({ query, pick, onBack }: { query: string; pick: ReturnType<typeof usePartPick>; onBack: () => void }) {
  const { t } = useTranslation();
  const { term, parts, loading, error, none } = usePartSuggestions(query);
  const { choice } = pick;
  const choosing = choice.status === 'choose';
  // One step at a time: the parts make way as soon as one of them is being read.
  const supplierStep = choosing || choice.status === 'loading';
  const suppliers = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!choosing) return;
    // The part that was clicked is gone, and the focus with it. It is not taken from where the user has put it since:
    // only from nowhere, or from what is around the list (the page, the dialog).
    const list = suppliers.current;
    const focused = document.activeElement;
    if (list && (!focused || focused.contains(list))) list.querySelector('button')?.focus();
  }, [choosing]);
  const offerDetail = (o: CatalogOffer, unit: string | null) => {
    const pack = packSize(o.supplierPart, unit);
    return join(o.supplierPart.sku ?? t('partSearch.noSku'), pack && t('partSearch.pack', { size: pack }));
  };
  return (
    <Stack gap="1">
      <OptionList label={t('partSearch.parts')} options={supplierStep ? [] : parts.map((p) => ({ key: p.id, title: p.name, detail: partDetail(p), images: p.effectiveImages, onSelect: () => void pick.choose(p, term) }))} />
      {choosing && (
        <Button type="button" size="sm" variant="ghost" alignSelf="start" ms="-3.5" onClick={onBack}>
          <LuArrowLeft />
          {t('partSearch.back')}
        </Button>
      )}
      <SearchStatus
        searching={!supplierStep && loading} loading={choice.status === 'loading'} none={none}
        error={choice.status === 'error' || (!supplierStep && error)}
        prompt={choice.status === 'choose' ? t('partSearch.chooseSupplier', { name: choice.name }) : undefined}
      />
      {choice.status === 'choose' && (
        <Box ref={suppliers}>
          <OptionList
            label={t('partSearch.suppliers')}
            options={choice.offers.map((o) => ({
              key: o.supplierPart.id, title: o.companyName, detail: offerDetail(o, choice.unit), onSelect: () => pick.take({ name: choice.name, unit: choice.unit, offer: o }),
            }))}
          />
        </Box>
      )}
    </Stack>
  );
}

/** The supplier parts of one company matching `query`. */
export function CompanyPartSuggestions({ companyId, query, onPick }: { companyId: string; query: string; onPick: (s: SupplierPartListItem) => void }) {
  const { t } = useTranslation();
  const { matches, loading, error, none } = useCompanyPartSuggestions(companyId, query);
  return (
    <Stack gap="1">
      <OptionList label={t('partSearch.parts')} options={matches.map((s) => ({ key: s.id, title: s.part?.name ?? '', detail: s.sku ?? t('partSearch.noSku'), onSelect: () => onPick(s) }))} />
      <SearchStatus searching={loading} error={error} none={none} />
    </Stack>
  );
}
