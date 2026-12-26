import { Box, Button, Stack, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import type { PartListItem, SupplierPartListItem } from '../../api/partbook/generated/model';
import { packSize, type CatalogOffer } from './partDetails';
import { useCompanyPartSuggestions, usePartSuggestions, type usePartPick } from './usePartSearch';

interface Option {
  key: string;
  title: string;
  detail: string;
  onSelect: () => void;
}

/** Listed in the flow of the page, not portalled: a modal dialog would hide a portalled list from assistive technology. */
function OptionList({ label, options }: { label: string; options: Option[] }) {
  if (options.length === 0) return null;
  return (
    <Box as="ul" aria-label={label} listStyleType="none" borderWidth="1px" rounded="md" maxH="16rem" overflowY="auto" p="1">
      {options.map((o) => (
        <li key={o.key}>
          <Button type="button" size="sm" variant="ghost" w="full" h="auto" py="1.5" justifyContent="flex-start" textAlign="start" whiteSpace="normal" onClick={o.onSelect}>
            <Box minW="0" overflowWrap="anywhere">
              <Text>{o.title}</Text>
              {o.detail && <Text textStyle="xs" color="fg.muted" fontWeight="normal">{o.detail}</Text>}
            </Box>
          </Button>
        </li>
      ))}
    </Box>
  );
}

function SearchStatus({ loading, error, none }: { loading: boolean; error: boolean; none: boolean }) {
  const { t } = useTranslation();
  const text = error ? t('partSearch.error') : loading ? t('loading') : none ? t('partSearch.none') : '';
  return <Text role="status" textStyle="sm" color={error ? 'fg.warning' : 'fg.muted'}>{text}</Text>;
}

/** What tells parts with alike names apart: who makes it under which number, else its description. */
export const partDetail = (p: PartListItem) => (p.manufacturerParts ?? []).map((m) => `${m.mpn} (${m.company.name})`).join(', ') || p.description;

const join = (...values: (string | null | undefined | false)[]) => values.filter(Boolean).join(' · ');

/** Parts matching `query`; then, for a part with several supplier parts, those to choose from. */
export function PartSuggestions({ query, pick }: { query: string; pick: ReturnType<typeof usePartPick> }) {
  const { t } = useTranslation();
  const { term, parts, loading, error, none } = usePartSuggestions(query);
  const { choice } = pick;
  const offerDetail = (o: CatalogOffer, unit: string | null) => {
    const pack = packSize(o.supplierPart, unit);
    return join(o.supplierPart.sku ?? t('partSearch.noSku'), pack && t('partSearch.pack', { size: pack }));
  };
  return (
    <Stack gap="1">
      <OptionList label={t('partSearch.parts')} options={parts.map((p) => ({ key: p.id, title: p.name, detail: partDetail(p), onSelect: () => void pick.choose(p, term) }))} />
      <SearchStatus loading={loading || choice.status === 'loading'} error={error || choice.status === 'error'} none={none} />
      {choice.status === 'choose' && (
        <>
          <Text textStyle="sm">{t('partSearch.chooseSupplier', { name: choice.name })}</Text>
          <OptionList
            label={t('partSearch.suppliers')}
            options={choice.offers.map((o) => ({
              key: o.supplierPart.id, title: o.companyName, detail: offerDetail(o, choice.unit), onSelect: () => pick.take({ name: choice.name, unit: choice.unit, offer: o }),
            }))}
          />
        </>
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
      <SearchStatus loading={loading} error={error} none={none} />
    </Stack>
  );
}
