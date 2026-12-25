import { Tag, Wrap } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { RouteAnchor } from '../../components/RouteLinks';
import { usePartLookup, useTemplates } from '../catalog/reference';
import { appliedFilters } from './appliedFilters';
import type { PartFilters } from './partFilters';

/** The applied filters as removable chips; nothing without one. */
export function AppliedFilterChips({ filters, onChange }: { filters: PartFilters; onChange: (f: PartFilters) => void }) {
  const { t } = useTranslation('parts');
  const { byId } = useTemplates();
  const variantOf = usePartLookup(filters.variantOf);
  const chips = appliedFilters(t, filters, byId, variantOf.data?.name);
  if (chips.length === 0) return null;
  return (
    <Wrap gap="2" role="group" aria-label={t('chips.list')}>
      {chips.map((c) => (
        <Tag.Root key={c.key} size="lg" maxW="full">
          <Tag.Label overflowWrap="anywhere">
            {c.to ? <RouteAnchor to={c.to} display="inline" color="inherit" textDecoration="underline">{c.label}</RouteAnchor> : c.label}
          </Tag.Label>
          <Tag.EndElement>
            <Tag.CloseTrigger aria-label={t('chips.remove', { filter: c.label })} onClick={() => onChange(c.without)} />
          </Tag.EndElement>
        </Tag.Root>
      ))}
    </Wrap>
  );
}
