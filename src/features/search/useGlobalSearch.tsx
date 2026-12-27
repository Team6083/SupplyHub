import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PAGE_SIZE } from '../../api/cursorPager';
import { useListCompanies, useListParts } from '../../api/partbook/generated/endpoints';
import { useBatchPage } from '../../api/procurementHub/batches';
import { useDeliveryList } from '../../api/procurementHub/deliveries';
import { useVendorOrderPage } from '../../api/procurementHub/vendorOrders';
import { useBackendAccess } from '../../auth/useAccess';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { paths } from '../../paths';
import { BatchStatusBadge } from '../batches/StatusBadges';
import { StatusBadge } from '../catalog/display';
import { partDetail } from '../catalog/PartSuggestions';
import type { PartEffectiveImage } from '../../api/partbook/generated/model';
import { CompanyRoles } from '../companies/CompanyRoles';
import { shortDay } from '../dates';
import { batchLabel, deliveryLabel, orderLabel } from '../labels';
import { OrderStatusBadge } from '../orders/StatusBadges';
import { emptyFilters, partListPath, toListParams } from '../parts/partFilters';
import { VoidedBadge } from '../receiving/StatusBadges';

/** Matches shown per kind of record; the list page has the rest. */
const SHOWN = 5;

export interface SearchRow {
  id: string;
  to: string;
  label: string;
  detail?: string;
  badge?: ReactNode;
  /** A part's images, for its thumbnail. */
  images?: PartEffectiveImage[];
}

/** The matches of one list; `more` when the list page (`to`) holds further ones. */
export interface SearchSection {
  title: string;
  to: string;
  rows: SearchRow[];
  more: boolean;
  isPending: boolean;
  error: unknown;
}

interface ListQuery<T> {
  data?: { items: T[]; nextCursor?: string | null };
  isPending: boolean;
  error: unknown;
}

/** The section of one list query, or none when the query is off: it may still hold another answer in the cache. */
function section<T>(enabled: boolean, title: string, to: string, query: ListQuery<T>, row: (record: T) => SearchRow): SearchSection[] {
  if (!enabled) return [];
  const items = query.data?.items ?? [];
  return [{ title, to, rows: items.slice(0, SHOWN).map(row), more: items.length > SHOWN || !!query.data?.nextCursor, isPending: query.isPending, error: query.error }];
}

const join = (...values: string[]) => values.filter(Boolean).join(' · ');
const listPath = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params)}`;

/** Parts and companies matching `q`; nothing is asked without text or unless the catalog grants the user. */
export function useCatalogSearch(q: string): SearchSection[] {
  const { t } = useTranslation();
  const enabled = useBackendAccess('partbook').status === 'granted' && !!q;
  // Variants have rows of their own: a SKU leads to the variant that has it, not to its template part.
  const filters = { ...emptyFilters, q, separateVariants: true };
  // The parameters of the first page of the lists linked to, so they share the cache.
  const parts = useListParts({ ...toListParams(filters), include: 'manufacturerParts', limit: PAGE_SIZE }, { query: { enabled } });
  const companies = useListCompanies({ q: q || undefined, limit: PAGE_SIZE }, { query: { enabled } });
  return [
    ...section(enabled, t('nav.parts'), partListPath(filters), parts, (p) => ({
      id: p.id, to: paths.part(p.id), label: p.name, detail: partDetail(p), badge: <StatusBadge status={p.status} />, images: p.effectiveImages,
    })),
    ...section(enabled, t('nav.companies'), listPath(paths.companies, { q }), companies, (c) => ({
      id: c.id, to: paths.company(c.id), label: c.name, detail: c.aliases.join(', '), badge: <CompanyRoles company={c} />,
    })),
  ];
}

/**
 * Batches, vendor orders and (for those who see receiving) deliveries matching `q`, ended and voided ones included.
 * Only for a component that renders once purchasing grants the user: its hooks need the backend to be configured.
 */
export function usePurchasingSearch(q: string): SearchSection[] {
  const { t } = useTranslation();
  const { canSeeReceiving } = usePurchasingRoles();
  const enabled = !!q;
  const receiving = enabled && canSeeReceiving;
  const batches = useBatchPage({ q }, undefined, enabled);
  const orders = useVendorOrderPage({ q }, undefined, enabled);
  const deliveries = useDeliveryList({ q }, undefined, receiving);
  return [
    ...section(enabled, t('pages.batches'), listPath(paths.batches, { q, ended: '1' }), batches, (b) => ({
      id: b.id, to: paths.batch(b.id), label: batchLabel(b), badge: <BatchStatusBadge status={b.status} />,
    })),
    ...section(enabled, t('purchasing:list.title'), listPath(paths.vendorOrders, { q, ended: '1' }), orders, (o) => ({
      id: o.id, to: paths.vendorOrder(o.id), label: orderLabel(o.number), detail: join(o.vendorName, o.externalOrderNo), badge: <OrderStatusBadge status={o.status} />,
    })),
    ...section(receiving, t('receiving:list.title'), listPath(paths.deliveries, { q, voided: 'all' }), deliveries, (d) => ({
      id: d.id, to: paths.delivery(d.id), label: deliveryLabel(d.number), detail: join(d.source, shortDay(d.receivedAt)), badge: d.voided ? <VoidedBadge /> : null,
    })),
  ];
}
