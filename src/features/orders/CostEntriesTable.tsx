import { Badge, Stack, Text } from '@chakra-ui/react';
import { DataTable, EmptyState, type DataColumn, type RowAction, TitleBar } from '@team6083/ui';
import { Button } from '@chakra-ui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBan, LuPencil, LuPlus, LuReceipt, LuTrash2 } from 'react-icons/lu';
import type { CostEntry, VendorOrder } from '../../api/procurementHub/types';
import { useDeleteCostEntry, useVoidCostEntry } from '../../api/procurementHub/vendorOrders';
import { ReasonModal } from '../../components/ReasonModal';
import { formatMoney } from '../money';
import { CostEntryModal } from './CostEntryModal';
import { ProvisionalTip } from './StatusBadges';
import { entryNumbers, isDerived } from './costEntries';
import { releaseOrderLock, useOrderLock } from './useOrderLock';

interface Props {
  order: VendorOrder;
  baseCurrency: string;
  baseDigits: number;
  teamName: (id: string) => string;
  canWrite: boolean;
  /** A buyer who is not a purchaser: only costs paid with the goods are theirs to add and change. */
  buyerOnly?: boolean;
  headingAs: 'h2' | 'h3';
}

/**
 * The "costs and adjustments" table: every amount on the order besides the goods. Rows are
 * numbered like the server's `entryNo`, so the reasons under the calculation can point at a row.
 */
export function CostEntriesTable({ order, baseCurrency, baseDigits, teamName, canWrite, buyerOnly = false, headingAs }: Props) {
  const { t, i18n } = useTranslation('purchasing');
  const [form, setForm] = useState<CostEntry | 'new' | null>(null);
  // Each with the order version the user saw when asking (Load latest replaces it).
  const [deleting, setDeleting] = useState<{ entry: CostEntry; version: number } | null>(null);
  const [voiding, setVoiding] = useState<{ entry: CostEntry; version: number } | null>(null);
  const del = useDeleteCostEntry(order.id);
  const voidEntry = useVoidCostEntry(order.id);
  const lock = useOrderLock(order.id, (latest) => {
    const update = (cur: { entry: CostEntry; version: number } | null) => cur && { entry: latest.costEntries.find((e) => e.id === cur.entry.id) ?? cur.entry, version: latest.version };
    setDeleting(update);
    setVoiding(update);
  }, () => {
    del.reset();
    voidEntry.reset();
  });
  const numbers = entryNumbers(order.costEntries);
  const draft = order.status === 'draft';
  const placed = order.status === 'placed';
  const editable = canWrite && (draft || placed);
  const lineNo = (id: string) => order.lines.find((l) => l.id === id)?.lineNo;

  const strike = (e: CostEntry, node: ReactNode) => (e.voided ? <Text as="span" textDecoration="line-through" color="fg.muted">{node}</Text> : node);
  const splitTo = (e: CostEntry) => {
    const a = e.allocation;
    if (a.mode === 'teams') return `${t('costs.modes.teams')}: ${(a.teamIds ?? []).map(teamName).join(', ')}`;
    if (a.mode === 'lines') return `${t('costs.modes.lines')}: ${(a.lineIds ?? []).map((id) => `#${lineNo(id) ?? '?'}`).join(', ')}`;
    if (a.mode === 'manual') return (a.amounts ?? []).map((x) => `#${lineNo(x.lineId) ?? '?'}: ${formatMoney(x.amount, e.currency, i18n.language)}`).join('; ');
    return t('costs.modes.all');
  };

  const columns: DataColumn<CostEntry>[] = [
    { key: 'no', header: '#', numeric: true, priority: 'secondary', cell: (e) => strike(e, numbers.get(e.id) ?? '—') },
    {
      key: 'type', header: t('costs.type'), priority: 'primary',
      cell: (e) => (
        <Stack gap="0">
          <span>
            {/* The reasons under the calculation name entries by number, and the # column is not on a phone. */}
            <Text as="span" hideFrom="lg" color="fg.muted" fontWeight="normal" me="1.5">#{numbers.get(e.id)}</Text>
            {strike(e, t(`costs.types.${e.type}`))}
          </span>
          {e.voided && <Badge alignSelf="flex-start" variant="subtle">{t('costs.voided')}</Badge>}
          {e.source !== 'manual' && <Text textStyle="xs" color="fg.muted">{t(`costs.source.${e.source}`)}</Text>}
        </Stack>
      ),
    },
    { key: 'settlement', header: t('costs.settlement'), cell: (e) => strike(e, t(`costs.settlements.${e.settlement}`)) },
    { key: 'currency', header: t('costs.currency'), priority: 'secondary', cell: (e) => strike(e, e.currency) },
    { key: 'amount', header: t('costs.amountShort'), numeric: true, cell: (e) => strike(e, formatMoney(e.amount, e.currency, i18n.language)) },
    {
      key: 'actual', header: t('costs.actualBaseShort', { currency: baseCurrency }), numeric: true,
      cell: (e) => {
        if (e.settlement !== 'separate') return null;
        if (e.currency === baseCurrency) return strike(e, formatMoney(e.amount, baseCurrency, i18n.language));
        return strike(e, e.actualAmountBase ? formatMoney(e.actualAmountBase, baseCurrency, i18n.language) : <ProvisionalTip />);
      },
    },
    { key: 'method', header: t('costs.refundMethod'), cell: (e) => (e.refundMethod ? strike(e, t(`costs.methods.${e.refundMethod}`)) : null) },
    { key: 'split', header: t('costs.splitTo'), cell: (e) => strike(e, splitTo(e)) },
    {
      key: 'note', header: t('costs.note'),
      cell: (e) => {
        const derived = placed && !e.voided && isDerived(e);
        if (!e.note && !e.voided && !derived) return null;
        return (
          <Stack gap="0">
            {strike(e, e.note || '—')}
            {e.voided && <Text textStyle="xs" color="fg.muted">{t('costs.voidedReason', { reason: e.voided.reason })}</Text>}
            {derived && <Text textStyle="xs" color="fg.muted">{t('costs.derivedHint')}</Text>}
          </Stack>
        );
      },
    },
  ];

  const rowActions = (e: CostEntry): RowAction[] => {
    const out: RowAction[] = [];
    if (e.voided || (buyerOnly && e.settlement === 'separate')) return out;
    out.push({ value: 'edit', icon: <LuPencil />, label: t('costs.edit'), onSelect: () => setForm(e) });
    if (draft) out.push({ value: 'delete', icon: <LuTrash2 />, label: t('costs.delete'), danger: true, onSelect: () => { del.reset(); setDeleting({ entry: e, version: order.version }); } });
    // An entry of a problem resolution or a closure is voided by undoing that action.
    if (placed && !isDerived(e)) out.push({ value: 'void', icon: <LuBan />, label: t('costs.void'), danger: true, onSelect: () => { voidEntry.reset(); setVoiding({ entry: e, version: order.version }); } });
    return out;
  };

  return (
    <Stack gap="2">
      <TitleBar level={headingAs === 'h3' ? 4 : 2} title={t('costs.title')} after={<Badge>{order.costEntries.length}</Badge>} end={editable && <Button size="sm" variant="outline" onClick={() => setForm('new')}><LuPlus />{t('costs.add')}</Button>} />
      <DataTable
        aria-label={t('costs.title')} rows={order.costEntries} columns={columns} getRowId={(e) => e.id} rowActions={editable ? rowActions : undefined}
        emptyCell="—"
        empty={<EmptyState icon={<LuReceipt />} title={t('costs.empty')} />}
      />
      <CostEntryModal
        order={order} teamName={teamName} baseDigits={baseDigits} buyerOnly={buyerOnly} entry={form && form !== 'new' ? form : null} open={form !== null} onClose={() => setForm(null)}
      />
      <ReasonModal
        open={!!deleting} danger title={t('costs.delete')} body={t('costs.deleteHelp')} confirmLabel={t('costs.delete')}
        loading={del.isPending} error={del.error} onClose={() => { releaseOrderLock(order.id, del.error); setDeleting(null); }} {...lock}
        onConfirm={() => deleting && del.mutate(deleting, { onSuccess: () => setDeleting(null) })}
      />
      <ReasonModal
        open={!!voiding} danger title={t('costs.void')} body={t('costs.voidHelp')} confirmLabel={t('costs.void')} reasonLabel={t('undo.reason')}
        loading={voidEntry.isPending} error={voidEntry.error} onClose={() => { releaseOrderLock(order.id, voidEntry.error); setVoiding(null); }} {...lock}
        onConfirm={(reason) => voiding && voidEntry.mutate({ ...voiding, reason }, { onSuccess: () => setVoiding(null) })}
      />
    </Stack>
  );
}
