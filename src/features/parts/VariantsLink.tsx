import { useTranslation } from 'react-i18next';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { toSearchParams, withVariantsOf, type PartFilters } from './partFilters';

/** How many variants a template part's row stands for, as a link to the list of them. */
export function VariantsLink({ filters, partId, counts }: { filters: PartFilters; partId: string; counts: { total: number; matching: number } }) {
  const { t } = useTranslation('parts');
  const { total, matching } = counts;
  return (
    // A link does not open the row; taller on a phone, for a finger.
    <RouteAnchor
      to={`${paths.parts}?${toSearchParams(withVariantsOf(filters, partId, matching))}`}
      display="inline-flex" alignItems="center" minH={{ base: '8', md: 'auto' }} my={{ base: '-1', md: '0' }} textStyle="sm" fontWeight="normal" color="fg.muted" textDecoration="underline"
    >
      {matching > 0 && matching < total ? t('variantsMatching', { count: total, matching }) : t('variantCount', { count: total })}
    </RouteAnchor>
  );
}
