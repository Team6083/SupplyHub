import { Box, Card, HStack, Stack, StackSeparator, Text } from '@chakra-ui/react';
import { EmptyState, TitleBar } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { LuSearch } from 'react-icons/lu';
import { BackendSection } from '../../auth/BackendSection';
import { useBackendAccess, type BackendAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ListSkeleton } from '../../components/PageStates';
import { RouteAnchor } from '../../components/RouteLinks';
import { hasImages, WithThumbnail } from '../catalog/PartImage';
import { useCatalogSearch, usePurchasingSearch, type SearchSection } from './useGlobalSearch';

/** Everything that matches `q`, from every backend that grants the user, one group per kind of record. */
export function SearchResults({ q }: { q: string }) {
  // No list takes a longer text.
  const term = q.trim().slice(0, 200);
  const purchasing = useBackendAccess('procurementHub');
  const catalog = useCatalogSearch(term);
  return purchasing.status === 'granted' ? <WithPurchasing q={term} catalog={catalog} /> : <Sections catalog={catalog} purchasing={[]} />;
}

function WithPurchasing({ q, catalog }: { q: string; catalog: SearchSection[] }) {
  return <Sections catalog={catalog} purchasing={usePurchasingSearch(q)} />;
}

const answered = (a: BackendAccess) => a.status === 'granted' || a.status === 'denied';

function Sections({ catalog, purchasing }: { catalog: SearchSection[]; purchasing: SearchSection[] }) {
  const { t } = useTranslation();
  const catalogAccess = useBackendAccess('partbook');
  const purchasingAccess = useBackendAccess('procurementHub');
  const all = [...catalog, ...purchasing];
  const none = answered(catalogAccess) && answered(purchasingAccess) && all.every((s) => !s.isPending && !s.error && s.rows.length === 0);
  return (
    <Stack gap="4">
      <BackendSection service="partbook">
        {catalog.map((s) => <Section key={s.title} section={s} />)}
      </BackendSection>
      <BackendSection service="procurementHub">
        {purchasing.map((s) => <Section key={s.title} section={s} />)}
      </BackendSection>
      {all.some((s) => s.isPending) && <ListSkeleton rows={2} />}
      {none && <EmptyState icon={<LuSearch />} title={t('noMatches')} />}
    </Stack>
  );
}

function Section({ section: { title, to, rows, more, error } }: { section: SearchSection }) {
  const { t } = useTranslation();
  if (rows.length === 0 && !error) return null;
  const thumbnails = hasImages(rows.map((r) => r.images));
  return (
    <Stack as="section" aria-label={title} gap="2">
      <TitleBar level={2} title={title} end={more && <RouteAnchor to={to} textStyle="sm" aria-label={`${t('search.showAll')}: ${title}`}>{t('search.showAll')}</RouteAnchor>} />
      {!!error && <ErrorAlert error={error} />}
      {rows.length > 0 && (
        <Card.Root size="sm">
          <Card.Body>
            <Stack as="ul" listStyleType="none" gap="2" separator={<StackSeparator />}>
              {rows.map((r) => (
                <Box as="li" key={r.id}>
                  <WithThumbnail images={r.images} slot={thumbnails}>
                    <HStack gap="2" wrap="wrap">
                      <RouteAnchor to={r.to}>{r.label}</RouteAnchor>
                      {r.badge}
                      {r.detail && <Text w="full" textStyle="xs" color="fg.muted" lineClamp={2} overflowWrap="anywhere">{r.detail}</Text>}
                    </HStack>
                  </WithThumbnail>
                </Box>
              ))}
            </Stack>
          </Card.Body>
        </Card.Root>
      )}
    </Stack>
  );
}
