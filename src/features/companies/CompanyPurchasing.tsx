import { Badge, Button, Card, HStack, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, FactList, TitleBar, type DataColumn } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPencil, LuShoppingCart } from 'react-icons/lu';
import { PAGE_SIZE, useCursorStack } from '../../api/cursorPager';
import { useListVendorOrders } from '../../api/procurementHub/generated/endpoints';
import { useBaseCurrency } from '../../api/procurementHub/meta';
import type { Vendor, VendorOrderSummary } from '../../api/procurementHub/types';
import { useVendors } from '../../api/procurementHub/vendors';
import type { Company } from '../../api/partbook/generated/model';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { CursorPager } from '../../components/CursorPager';
import { ErrorAlert } from '../../components/ErrorAlert';
import { ListSkeleton } from '../../components/PageStates';
import { RouteAnchor } from '../../components/RouteLinks';
import { StatusBadge } from '../../components/StatusBadge';
import { paths } from '../../paths';
import { shortDate } from '../dates';
import { orderLabel } from '../labels';
import { formatMoney } from '../money';
import { OrderProgressBadges, OrderStatusBadge, ProvisionalTip } from '../orders/StatusBadges';
import { VendorModal } from '../vendors/VendorModal';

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
    { key: 'progress', header: t('purchasing:progress.title'), cell: (o) => <HStack gap="2" wrap="wrap"><OrderProgressBadges order={o} /></HStack> },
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

/**
 * What purchasing keeps about a company: the settings of the vendor linked to it and the orders placed with that
 * vendor. A supplier without a vendor gets one line for those who may edit vendors, and nothing for everyone else.
 */
export function CompanyPurchasing({ company }: { company: Company }) {
  const { t } = useTranslation('companies');
  const { canEditVendors } = usePurchasingRoles();
  // Inactive vendors stay linked to their company, so they count.
  const vendors = useVendors(true);
  // The row the dialog was opened with: its version is the one sent.
  const [editing, setEditing] = useState<Vendor | null>(null);
  const vendor = (vendors.data as Vendor[] | undefined)?.find((v) => v.partbookCompanyId === company.id);

  if (vendors.isPending) return <ListSkeleton rows={2} />;
  if (!vendors.data) return <LoadFailed error={vendors.error} retry={() => void vendors.refetch()} />;
  return (
    <>
      {vendor && (
        <>
          <Stack gap="3">
            <TitleBar
              level={2} title={t('purchasingSettings')}
              end={canEditVendors && <Button size="sm" variant="outline" onClick={() => setEditing(vendor)}><LuPencil />{t('common:actions.edit')}</Button>}
            />
            <Card.Root>
              <Card.Body>
                <FactList
                  items={[
                    { label: t('vendorStatus'), value: vendor.active ? <StatusBadge tone="done">{t('vendorActive')}</StatusBadge> : <StatusBadge tone="neutral">{t('common:status.inactive')}</StatusBadge> },
                    { label: t('vendorCurrency'), value: vendor.defaultCurrency || '—' },
                    { label: t('vendorNotes'), value: vendor.notes ? <Text whiteSpace="pre-wrap">{vendor.notes}</Text> : '—' },
                  ]}
                />
              </Card.Body>
            </Card.Root>
          </Stack>
          <CompanyVendorOrders vendorId={vendor.id} />
        </>
      )}
      {!vendor && company.isSupplier && canEditVendors && (
        <Text textStyle="sm" color="fg.muted">
          {t('noVendor')} <RouteAnchor to={paths.adminVendors}>{t('manageVendors')}</RouteAnchor>
        </Text>
      )}
      {/* Outside the branches above, so it stays open when a refetch no longer finds the vendor (unlinked meanwhile). */}
      <VendorModal open={editing !== null} vendor={editing} onClose={() => setEditing(null)} />
    </>
  );
}
