import { Button, HStack, Stack, Text } from '@chakra-ui/react';
import { ToggleTip } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import type { PartListManufacturerPart } from '../../api/partbook/generated/model';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';

/** While searching, a manufacturer part whose MPN holds the text comes first: it is why the row matched. */
function matchesFirst(items: PartListManufacturerPart[], q: string) {
  const text = q.trim().toLowerCase();
  if (!text) return items;
  const matches = (m: PartListManufacturerPart) => m.mpn.toLowerCase().includes(text);
  return [...items.filter(matches), ...items.filter((m) => !matches(m))];
}

/** "Company · MPN", wrapping rather than cut off, so the end of an MPN is never hidden. */
function Maker({ item }: { item: PartListManufacturerPart }) {
  return (
    <Text as="span" minW="0" overflowWrap="anywhere">
      <Text as="span" color="fg.muted">
        <RouteAnchor to={paths.company(item.company.id)} display="inline" color="inherit">{item.company.name}</RouteAnchor> ·{' '}
      </Text>
      {item.mpn}
    </Text>
  );
}

/** Who makes a part: its first manufacturer part, and the rest behind "+N more" (a tap or a key press opens it). */
export function PartManufacturers({ items, q }: { items: PartListManufacturerPart[]; q: string }) {
  const { t } = useTranslation('parts');
  const all = matchesFirst(items, q);
  const [first, ...rest] = all;
  if (!first) return null;
  const more = t('common:more', { count: rest.length });
  return (
    <HStack as="span" display="flex" columnGap="2" rowGap="0" wrap="wrap" whiteSpace="normal" textStyle="sm" fontWeight="normal" textAlign="start">
      <Maker item={first} />
      {rest.length > 0 && (
        <ToggleTip
          contentProps={{ 'aria-label': t('manufacturerParts'), maxW: 'sm', textStyle: 'sm' }}
          content={<Stack as="span" gap="1">{all.map((m) => <Maker key={m.id} item={m} />)}</Stack>}
        >
          <Button variant="plain" size="sm" h="auto" minW="0" p="0" color="fg.muted" textDecoration="underline" aria-label={`${more}: ${t('manufacturerParts')}`}>
            {more}
          </Button>
        </ToggleTip>
      )}
    </HStack>
  );
}
