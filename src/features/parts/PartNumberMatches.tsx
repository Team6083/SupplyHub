import { Card, Stack, Text } from '@chakra-ui/react';
import { TitleBar } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { useListManufacturerParts, useListSupplierParts } from '../../api/partbook/generated/endpoints';
import type { ListPartsStatus } from '../../api/partbook/generated/model';
import { CompanyLink, PartLink, joined } from '../catalog/display';

export interface PartNumberMatch { id: string; partId: string; label: string; companyId: string }

/**
 * The parts found by a complete manufacturer part number or supplier SKU. The part search matches names only, so the
 * text of the search is also looked up (exactly, case-insensitive, on the server) as an MPN and as a SKU. The status is
 * the search's own, so a part the table hides is not offered here either.
 */
export function usePartNumberMatches(text: string, status: ListPartsStatus): PartNumberMatch[] {
  const { t } = useTranslation('parts');
  const q = text.trim();
  const enabled = q.length > 0;
  const mparts = useListManufacturerParts({ mpn: q, status, limit: 10 }, { query: { enabled } });
  const sparts = useListSupplierParts({ sku: q, status, limit: 10 }, { query: { enabled } });
  if (!enabled) return [];
  return [
    ...(mparts.data?.items ?? []).map((m) => ({ id: m.id, partId: m.partId, label: t('matches.mpn', { value: m.mpn }), companyId: m.companyId })),
    ...(sparts.data?.items ?? []).filter((s) => s.sku !== null).map((s) => ({ id: s.id, partId: s.partId, label: t('matches.sku', { value: s.sku }), companyId: s.companyId })),
  ];
}

/** The "Part number matches" card above the parts table; nothing without matches. */
export function PartNumberMatches({ matches }: { matches: PartNumberMatch[] }) {
  const { t } = useTranslation('parts');
  if (matches.length === 0) return null;
  return (
    <Card.Root size="sm" aria-label={t('matches.title')} role="region">
      <Card.Body>
        <Stack gap="2">
          <TitleBar level={3} title={t('matches.title')} />
          {matches.map((l) => (
            <Text key={l.id} textStyle="sm">
              {joined([<PartLink key="p" id={l.partId} />, <Text as="span" key="m" color="fg.muted">{l.label}</Text>, <CompanyLink key="c" id={l.companyId} />])}
            </Text>
          ))}
        </Stack>
      </Card.Body>
    </Card.Root>
  );
}
