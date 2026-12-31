import { Badge, Button, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, TitleBar, type DataColumn } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { LuShoppingCart } from 'react-icons/lu';
import { PAGE_SIZE, useCursorStack } from '../../api/cursorPager';
import { useListVendorOrders } from '../../api/procurementHub/generated/endpoints';
import { useBaseCurrency, useMeta } from '../../api/procurementHub/meta';
import type { Vendor, VendorOrderSummary } from '../../api/procurementHub/types';
import { useImportVendor, useVendors } from '../../api/procurementHub/vendors';
import type { Company } from '../../api/partbook/generated/model';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { CursorPager } from '../../components/CursorPager';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ListSkeleton } from '../../components/PageStates';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { shortDate } from '../dates';
import { orderLabel } from '../labels';
import { formatMoney } from '../money';
import { OrderProgressBadges, OrderStatusBadge, ProvisionalTip } from '../orders/StatusBadges';

function LoadFailed({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <Stack gap="3">
      <ErrorAlert error={error} />
      <Button size="sm" variant="outline" alignSelf="start" onClick={retry}>{t('actions.retry')}</Button>
    </Stack>
  );
}

/**
 * The orders placed with one vendor, newest first, paged. Members who are not purchasers, receivers or system admins get
 * only the orders with lines of their teams or batches, with counts and amounts limited to those lines.
 */
function CompanyVendorOrders({ vendorId }: { vendorId: string }) {
  const { t, i18n } = useTranslation(['companies', 'purchasing']);
  const baseCurrency = useBaseCurrency();
  // Purchasers, receivers and system admins see every order (the same people who see the receiving pages).
  const { canSeeReceiving: seesAll } = usePurchasingRoles();
  const pager = useCursorStack(vendorId);
  const list = useListVendorOrders({ vendorId, limit: PAGE_SIZE, cursor: pager.cursors.at(-1) });
  const rows = (list.data?.items ?? []) as VendorOrderSummary[];
  const nextCursor = list.data?.nextCursor ?? null;
  const columns: DataColumn<VendorOrderSummary>[] = [
    { key: 'no', header: t('purchasing:list.number'), priority: 'primary', cell: (o) => <RouteAnchor to={paths.vendorOrder(o.id)}>{orderLabel(o.number)}</RouteAnchor> },
    { key: 'status', header: t('purchasing:line.status'), cell: (o) => <HStack gap="2"><OrderStatusBadge status={o.status} />{o.provisional && <ProvisionalTip />}</HStack> },
    { key: 'progress', header: t('purchasing:progress.title'), cell: (o) => <HStack gap="2" wrap={{ base: 'wrap', md: 'nowrap' }}><OrderProgressBadges order={o} /></HStack> },
    { key: 'lines', header: t('purchasing:list.lines'), numeric: true, cell: (o) => (o.restricted ? <Badge variant="outline">{t('purchasing:list.visibleLines', { count: o.lineCount })}</Badge> : o.lineCount) },
    { key: 'net', header: t('purchasing:breakdown.net'), numeric: true, cell: (o) => (o.restricted ? '—' : formatMoney(o.netBase, baseCurrency, i18n.language)) },
    { key: 'placed', header: t('purchasing:details.placedAt'), priority: 'secondary', cell: (o) => shortDate(o.placedAt) },
  ];
  return (
    <Stack gap="3">
      <TitleBar level={2} title={t('vendorOrders')} description={seesAll ? undefined : t('vendorOrdersLimited')} />
      {list.isPending && <ListSkeleton rows={2} />}
      {list.error && <LoadFailed error={list.error} retry={() => void list.refetch()} />}
      {list.data && (
        <DataTable
          aria-label={t('vendorOrders')} rows={rows} columns={columns} getRowId={(o) => o.id}
          empty={<EmptyState size="sm" icon={<LuShoppingCart />} title={t(seesAll ? 'noVendorOrders' : 'noVisibleVendorOrders')} />}
        />
      )}
      <CursorPager page={pager.page} hasNext={nextCursor !== null} loading={list.isFetching} onPrevious={pager.previous} onNext={() => nextCursor && pager.next(nextCursor)} />
    </Stack>
  );
}

/** For a supplier company without a vendor: makes one from it. */
function UseForPurchasing({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const add = useImportVendor();
  return (
    <Stack gap="2" align="start">
      <Text textStyle="sm" color="fg.muted">{t('noVendor')}</Text>
      <Button size="sm" variant="outline" loading={add.isPending} onClick={() => add.mutate(companyId)}><LuShoppingCart />{t('useForPurchasing')}</Button>
      <ErrorAlert error={add.error} />
    </Stack>
  );
}

/**
 * The orders placed with the vendor linked to a company. A supplier without a vendor gets a button for those who may
 * edit vendors to make one, and nothing for everyone else. The vendor's settings are facts of the company's card
 * (useVendorFacts).
 */
export function CompanyPurchasing({ company }: { company: Company }) {
  const { canEditVendors } = usePurchasingRoles();
  const partbookEnabled = useMeta().data?.partbookEnabled ?? false;
  // Inactive vendors stay linked to their company, so they count.
  const vendors = useVendors(true);
  const vendor = (vendors.data as Vendor[] | undefined)?.find((v) => v.partbookCompanyId === company.id);

  if (vendors.isPending) return <ListSkeleton rows={2} />;
  if (!vendors.data) return <LoadFailed error={vendors.error} retry={() => void vendors.refetch()} />;
  if (vendor) return <CompanyVendorOrders vendorId={vendor.id} />;
  return company.isSupplier && canEditVendors && partbookEnabled ? <UseForPurchasing key={company.id} companyId={company.id} /> : null;
}
