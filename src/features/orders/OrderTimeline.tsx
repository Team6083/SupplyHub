import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuBan, LuCheck, LuFilePlus, LuPackageCheck, LuPencil, LuPlus, LuReceipt, LuRotateCcw, LuSend, LuTrash2, LuTriangleAlert, LuUndo2, LuX } from 'react-icons/lu';
import { useMe } from '../../api/procurementHub/me';
import { useBaseCurrency } from '../../api/procurementHub/meta';
import { useOrderAudit } from '../../api/procurementHub/vendorOrders';
import type { AuditEvent, TeamSummary, Vendor, VendorOrder } from '../../api/procurementHub/types';
import { AuditTimeline, auditActionKey, isSystemActor } from '../../components/AuditTimeline';
import { formatMoney } from '../money';

const actionIcons: Record<string, ReactNode> = {
  'vendor_order.created': <LuFilePlus />, 'vendor_order.updated': <LuPencil />, 'vendor_order.placed': <LuSend />, 'vendor_order.unplaced': <LuUndo2 />,
  'vendor_order.cancelled': <LuBan />, 'vendor_order.uncancelled': <LuRotateCcw />,
  'vendor_order.line_added': <LuPlus />, 'vendor_order.line_updated': <LuPencil />, 'vendor_order.line_removed': <LuX />,
  'vendor_order.line_closed': <LuCheck />, 'vendor_order.line_reopened': <LuRotateCcw />, 'vendor_order.line_status_derived': <LuPencil />,
  'vendor_order.cost_entry_added': <LuReceipt />, 'vendor_order.cost_entry_updated': <LuPencil />, 'vendor_order.cost_entry_deleted': <LuTrash2 />, 'vendor_order.cost_entry_voided': <LuX />,
  'vendor_order.problem_reported': <LuTriangleAlert />, 'vendor_order.problem_resolved': <LuCheck />, 'vendor_order.problem_resolved_undone': <LuUndo2 />,
  'vendor_order.delivery_matched': <LuPackageCheck />, 'vendor_order.delivery_match_voided': <LuUndo2 />,
};

type Change = NonNullable<AuditEvent['changes']>[number];

/** The fields whose values are codes, and where the words for each code are. */
const CODES: Record<string, string> = { type: 'costs.types', settlement: 'costs.settlements', refundMethod: 'costs.methods', closure: 'close' };

/** The order's timeline: its own, its lines', cost entry and problem events (filtered by the server per caller). */
export function OrderTimeline({ order, teams, vendors }: { order: VendorOrder; teams: TeamSummary[]; vendors: Vendor[] }) {
  const { t, i18n } = useTranslation('purchasing');
  const { me } = useMe();
  const baseCurrency = useBaseCurrency();
  const audit = useOrderAudit(order.id);
  const teamName = (id: string) => teams.find((x) => x.id === id)?.name;
  const lineRef = (id: string) => {
    const no = order.lines.find((l) => l.id === id)?.lineNo;
    return no === undefined ? undefined : `#${no}`;
  };
  // A cost split as the server writes it: "all", "teams id,id", "lines id,id" or "manual id=amount,id=amount".
  const split = (s: string): string | undefined => {
    if (s === 'all') return t('costs.modes.all');
    const [mode = '', list = ''] = s.split(' ');
    const parts = list.split(',').map((part) => {
      const [id = '', amount] = part.split('=');
      const name = mode === 'teams' ? teamName(id) : lineRef(id);
      return name && (amount ? `${name}: ${amount}` : name);
    });
    return ['teams', 'lines', 'manual'].includes(mode) && parts.every(Boolean) ? `${t(`costs.modes.${mode}`)}: ${parts.join(', ')}` : undefined;
  };
  /** Undefined: an id whose name is not known here. */
  const value = (field: string, v: unknown): string | undefined => {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'boolean') return v ? '✓' : '✗';
    if (field === 'unitPrices' && typeof v === 'object') return Object.entries(v).map(([no, price]) => `${no}: ${price}`).join(', ');
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (field === 'vendorId') return vendors.find((x) => x.id === s)?.name;
    if (field === 'teamId') return teamName(s);
    if (field === 'allocation') return split(s);
    if (field === 'chargedAmountBase' || field === 'actualAmountBase') return formatMoney(s, baseCurrency);
    if (CODES[field] && i18n.exists(`${CODES[field]}.${s}`, { ns: 'purchasing' })) return t(`${CODES[field]}.${s}`);
    if (field === 'status') {
      for (const ns of ['orderStatus', 'lineStatus']) if (i18n.exists(`${ns}.${s}`, { ns: 'purchasing' })) return t(`${ns}.${s}`);
    }
    return s;
  };
  const change = (c: Change): string => {
    // Owners and buyers are recorded as user ids, which say nothing to a reader: only that they changed is shown.
    if (c.field === 'ownerIds') return t('timeline.ownersChanged');
    if (c.field === 'buyerIds') return t('timeline.buyersChanged');
    // The ids of the reset cost entries are recorded here.
    if (c.field === 'costEntries.allocation') return t('timeline.splitsReset');
    // What a member of one team sees instead of the order's money changes.
    if (c.field === 'accounting') return t('timeline.accountingUpdated');
    // A currency change clears the prices: only the old ones are worth showing.
    if (c.field === 'unitPrices') return `${t('timeline.pricesCleared')}: ${value(c.field, c.from)}`;
    const field = t(`timeline.fields.${c.field}`, { defaultValue: c.field });
    const from = value(c.field, c.from);
    const to = value(c.field, c.to);
    return from === undefined || to === undefined ? t('timeline.changed', { field }) : `${field}: ${from} → ${to}`;
  };
  const detail = (ev: AuditEvent) => (ev.changes ?? []).map(change).join('; ');
  return (
    <AuditTimeline
      audit={audit} emptyTitle={t('timeline.empty')}
      format={{
        title: (ev) => t(auditActionKey(ev.action), { defaultValue: ev.action }),
        detail,
        icon: (ev) => actionIcons[ev.action],
        // Purchasers and receivers are not team members, so their names are not known here: a neutral "Someone".
        actor: (a) => (isSystemActor(a) ? t('timeline.system') : a === me?.id ? t('timeline.you') : t('timeline.someone')),
      }}
    />
  );
}
