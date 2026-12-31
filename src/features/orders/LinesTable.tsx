import { ClampedText } from '../../components/ClampedText';
import { InlineEdit } from '../../components/InlineEdit';
import { ProductLinkIcon } from '../../components/ProductLinkIcon';
import { currencyFractionDigits, formatMoney, validateAmount } from '../money';
import { Flex, HStack, IconButton, Link, Stack, Text } from '@chakra-ui/react';
import { DataTable, ToggleTip, type DataColumn, type RowAction } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { LuInfo, LuPackage, LuPencil, LuTrash2, LuTriangleAlert, LuUndo2, LuX } from 'react-icons/lu';
import type { VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { safeHttpUrl } from '../batches/itemForm';
import { CopyableCode } from '../catalog/display';
import { shortDay } from '../dates';
import { RouteAnchor } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { LineStatusBadge, ProvisionalTip } from './StatusBadges';
import { StatusBadge } from '../../components/StatusBadge';
import type { PriceSaves } from './usePriceSaves';

const TOTALS = Symbol('totals');
type Row = VendorOrderLine | typeof TOTALS;

/**
 * The unit price as an editable text: click it to type, and it saves on Enter or when it loses focus (Escape cancels).
 * A failed save keeps the typed value and says so in a word; the error itself shows once, above the table. While the
 * order is locked by a conflict the price cannot be edited, and Load latest replaces what was typed.
 */
function PriceCell({ order, line, prices }: { order: VendorOrder; line: VendorOrderLine; prices: PriceSaves }) {
  const { t } = useTranslation('purchasing');
  const edit = prices.edits[line.id];
  const locked = prices.lock.locked;
  const saved = line.unitPrice ?? '';
  const value = edit?.draft ?? saved;
  const revert = () => prices.revert(line.id);
  const type = (typed: string) => prices.type(line, typed, { version: order.version, price: line.unitPrice, currency: order.currency });
  // A price is wrong when it is malformed; an empty price is only wrong on a placed order, which needs one on every line.
  const problem = (typed: string) => {
    const next = typed.trim();
    return next ? validateAmount(next, { digits: currencyFractionDigits(order.currency) }) : order.status === 'placed' ? 'format' : null;
  };
  const error = problem(value);
  const failed = edit?.status === 'failed' || (locked && value !== saved);
  const save = (typed: string) => {
    const next = typed.trim();
    if (locked) return;
    // Compared with what was last submitted, which the line does not show yet while that save is on its way.
    const pending = edit?.status === 'pending';
    if (next === (pending ? edit.sent : saved)) {
      if (!pending) revert();
      return;
    }
    // A price that cannot be saved is not kept on screen: an empty one on a placed order goes back to the saved price.
    if (!next && problem(next)) { revert(); return; }
    if (problem(next)) return;
    // If someone else changed this price or the currency since typing began, the version typed on is sent, which the
    // server refuses. Other changes to the order do not stand in the way.
    const seen = edit?.typedOn;
    const version = seen && (seen.price !== line.unitPrice || seen.currency !== order.currency) ? seen.version : order.version;
    prices.save(line, { teamId: line.teamId, name: line.name, sku: line.sku, quantity: line.quantity, unitsPerPack: line.unitsPerPack, unitPrice: next || null }, version);
  };
  const est = line.estimatedUnitPrice;
  // An empty price reads "not set" (grey), so it is never mistaken for a price; the item's estimate is only the hint
  // while typing.
  const hint = est ? (est.currency === order.currency ? est.amount : `${est.amount} ${est.currency}`) : undefined;
  const placeholder = { preview: t('line.priceUnset'), edit: hint ?? '' };
  return (
    <Stack gap="1" align="flex-end">
      <InlineEdit
        value={value} onValueChange={type} onCommit={save} onRevert={revert} disabled={locked}
        placeholder={placeholder} invalid={!!error || failed} label={t('line.priceOf', { n: line.lineNo })}
        inputProps={{ inputMode: 'decimal' }}
      />
      {error && value.trim() && <Text textStyle="xs" color="fg.error">{t(`amount.${error}`)}</Text>}
      {failed && !error && <Text textStyle="xs" color="fg.error">{t('line.notSaved')}</Text>}
    </Stack>
  );
}

interface Props {
  order: VendorOrder;
  baseCurrency: string;
  teamName: (id: string) => string;
  /** Adding to, editing, removing, closing and reopening lines. */
  canManage: boolean;
  /** Typing unit prices. */
  canBuy: boolean;
  /** Whether a line's batch is one the user can open. */
  linksBatch?: (teamId: string) => boolean;
  prices: PriceSaves;
  onEdit: (l: VendorOrderLine) => void;
  onRemove: (l: VendorOrderLine) => void;
  onClose: (l: VendorOrderLine) => void;
  onReopen: (l: VendorOrderLine) => void;
}

export function LinesTable({ order, baseCurrency, teamName, canManage, canBuy, linksBatch = () => true, prices, onEdit, onRemove, onClose, onReopen }: Props) {
  const { t, i18n } = useTranslation('purchasing');
  const navigate = useNavigate();
  // One error for the table; it stays as long as any of its lines has one.
  // Someone who can no longer set prices is told that instead of why their last save failed.
  const error = canBuy ? order.lines.map((l) => prices.edits[l.id]?.error).find(Boolean) : undefined;
  const editable = canManage && order.status !== 'cancelled';
  const priceable = canBuy && order.status !== 'cancelled';
  const placed = order.status === 'placed';
  // Base-currency amounts; provisional ones (computed from a reference rate) are marked.
  const money = (v: string | null, provisional = false) => (
    <span title={provisional && v ? t('provisional') : undefined}>
      {provisional && v ? '≈ ' : ''}{formatMoney(v, baseCurrency, i18n.language)}
    </span>
  );
  // The goods amount is the vendor's invoice line, in the order currency.
  const orderMoney = (v: string | null) => formatMoney(v, order.currency, i18n.language);
  const columns: DataColumn<VendorOrderLine>[] = [
    { key: 'no', header: '#', numeric: true, priority: 'secondary', cell: (l) => l.lineNo },
    {
      key: 'name', header: t('line.name'), priority: 'primary',
      cell: (l) => (
        <Stack gap="0" minW="48">
          {/* Above the copy button of the SKU below, whose hit area reaches into this line. */}
          <Flex as="span" align="flex-start" gap="1.5" position="relative" zIndex="1" w="fit-content" maxW="full">
            {/* The reasons and cost splits name lines by number, and the # column is not on a phone. */}
            <Text as="span" hideFrom="lg" color="fg.muted" fontWeight="normal">#{l.lineNo}</Text>
            {safeHttpUrl(l.productUrl)
              ? <Link href={safeHttpUrl(l.productUrl)} target="_blank" rel="noopener noreferrer" color="fg" textUnderlineOffset="3px" minW="0"><ClampedText text={l.name} /></Link>
              : <ClampedText text={l.name} minW="0" />}
            <ProductLinkIcon url={l.productUrl} />
          </Flex>
          {l.sku && <Text textStyle="xs" color="fg.muted"><CopyableCode value={l.sku} /></Text>}
          {l.neededBy && <Text textStyle="xs" color="fg.muted">{t('line.neededBy', { date: shortDay(l.neededBy) })}</Text>}
        </Stack>
      ),
    },
    { key: 'team', header: t('line.team'), priority: 'secondary', cell: (l) => teamName(l.teamId) },
    {
      key: 'qty', header: t('line.quantity'), numeric: true,
      cell: (l) => (l.unitsPerPack > 1
        ? (
          <Stack gap="0" align="flex-end">
            <span>{l.quantity}</span>
            <Text textStyle="xs" color="fg.muted">{t('common:partSearch.pack', { size: l.unitsPerPack })}</Text>
          </Stack>
        )
        : l.quantity),
    },
    {
      key: 'price', header: t('line.unitPriceShort'), numeric: true,
      cell: (l) => (priceable ? <PriceCell order={order} line={l} prices={prices} /> : formatMoney(l.unitPrice, order.currency, i18n.language)),
    },
    ...(placed
      ? [{
        key: 'received', header: t('line.received'), numeric: true,
        cell: (l: VendorOrderLine) => (
          <HStack gap="1" justify="flex-end">
            {/* The problems are behind an icon: the cell stays one line, and the details open on click. */}
            {(l.openProblemQuantity > 0 || l.problems.some((p) => p.deliveryId)) && (
              <ToggleTip
                content={(
                  <Stack gap="1" align="flex-start">
                    {l.openProblemQuantity > 0 && <StatusBadge tone="attention">{t('line.problem', { count: l.openProblemQuantity })}</StatusBadge>}
                    {/* deliveryId is only filled for purchasers, receivers and system admins, who can open the delivery. */}
                    {l.problems.filter((p) => p.deliveryId).map((p) => (
                      <RouteAnchor key={p.id} to={paths.delivery(p.deliveryId!)} textStyle="xs">
                        {t('line.problemLink', { count: p.quantity, type: t(`receiving:problemType.${p.type}`), state: p.resolution ? t(`receiving:problem.actions.${p.resolution}`) : t('receiving:problem.open') })}
                      </RouteAnchor>
                    ))}
                  </Stack>
                )}
              >
                <IconButton variant="ghost" size="2xs" colorPalette={l.openProblemQuantity > 0 ? 'orange' : 'gray'} aria-label={t('line.problem', { count: l.openProblemQuantity })}>
                  {l.openProblemQuantity > 0 ? <LuTriangleAlert /> : <LuInfo />}
                </IconButton>
              </ToggleTip>
            )}
            <span>{l.receivedQuantity} / {l.expectedQuantity}</span>
          </HStack>
        ),
      }]
      : []),
    { key: 'status', header: t('line.status'), cell: (l) => <LineStatusBadge status={l.status} /> },
    { key: 'goods', header: t('line.goods'), numeric: true, priority: 'secondary', cell: (l) => orderMoney(l.lineC) },
    { key: 'checkout', header: t('line.checkout'), numeric: true, priority: 'secondary', cell: (l) => money(l.sharedBase, l.costProvisional) },
    { key: 'separate', header: t('line.separate'), numeric: true, priority: 'secondary', cell: (l) => money(l.separateBase, l.separateProvisional) },
    { key: 'total', header: t('line.total'), numeric: true, cell: (l) => money(l.totalBase, l.costProvisional || l.separateProvisional) },
  ];
  const rowActions = (l: VendorOrderLine): RowAction[] => {
    const out: RowAction[] = [];
    if (l.batchId && linksBatch(l.teamId)) out.push({ value: 'batch', icon: <LuPackage />, label: t('line.openBatch'), onSelect: () => void navigate(paths.batch(l.batchId!)) });
    if (!editable) return out;
    // Edit sends the whole line, so it waits until the line's price is saved.
    if (order.status === 'draft' || placed) out.push({ value: 'edit', icon: <LuPencil />, label: t('line.edit'), disabled: !!prices.edits[l.id]?.status, onSelect: () => onEdit(l) });
    if (order.status === 'draft') out.push({ value: 'remove', icon: <LuTrash2 />, label: t('line.remove'), danger: true, onSelect: () => onRemove(l) });
    if (placed && l.closure) out.push({ value: 'reopen', icon: <LuUndo2 />, label: t('close.reopen'), onSelect: () => onReopen(l) });
    if (placed && !l.closure && l.receivedQuantity < l.expectedQuantity && l.openProblemQuantity === 0) {
      out.push({ value: 'close', icon: <LuX />, label: t('close.action'), danger: true, onSelect: () => onClose(l) });
    }
    return out;
  };
  // The totals row: the goods total in the order currency, with-checkout costs, separate payments and the net total, all from the order's totals.
  const showTotals = !order.restricted && order.lines.length > 0;
  const totalsCell: Record<string, ReactNode> = {
    name: <b>{t('line.totals')}</b>,
    goods: orderMoney(order.totals.linesC),
    checkout: money(order.totals.sharedBase, order.totals.factorProvisional),
    separate: money(order.totals.separateBase, order.lines.some((l) => l.separateProvisional)),
    total: <HStack gap="2" justify="flex-end">{order.totals.provisional && <ProvisionalTip />}<b>{money(order.totals.netBase, order.totals.provisional)}</b></HStack>,
  };
  const rows: Row[] = showTotals ? [...order.lines, TOTALS] : order.lines;
  const cols: DataColumn<Row>[] = columns.map((c) => ({ ...c, sortValue: c.sortValue && ((r: Row) => (r === TOTALS ? null : c.sortValue!(r))), cell: (r: Row) => (r === TOTALS ? (totalsCell[c.key] ?? null) : c.cell(r)) }));
  return (
    <Stack gap="2">
      {/* A conflict met elsewhere locks the prices too; only this table's own failures are shown here. */}
      <ErrorAlert error={error} {...prices.lock} locked={prices.lock.locked && !!error} />
      <DataTable
        aria-label={t('line.title')} rows={rows} columns={cols} getRowId={(l) => (l === TOTALS ? 'totals' : l.id)}
        rowActions={(r) => (r === TOTALS ? [] : rowActions(r))}
      />
    </Stack>
  );
}
