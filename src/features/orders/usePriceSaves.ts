import { useCallback, useRef, useState } from 'react';
import type { VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { usePutLine, type LineBody } from '../../api/procurementHub/vendorOrders';
import { currencyFractionDigits, validateAmount } from '../money';
import { useOnUnlock, useOrderLock } from './useOrderLock';

/** The order as the user saw it when they started typing a price. */
export interface SeenOrder {
  version: number;
  price: string | null;
  currency: string;
}

/** What is typed in, or being saved from, one line's price field. */
export interface PriceEdit {
  draft: string;
  typedOn?: SeenOrder;
  /** The last submitted price, while its save is pending or has failed. */
  sent?: string;
  status?: 'pending' | 'failed';
  error?: unknown;
  /** What the pending save was typed on; a failed save gets it back. */
  base?: SeenOrder;
  seq?: number;
}

type Edits = Record<string, PriceEdit>;

/** Whether some price is not saved: being saved, failed, or typed but impossible to save. */
export function priceUnsaved(order: VendorOrder, edits: Edits): boolean {
  return order.lines.some((l) => {
    const e = edits[l.id];
    if (!e) return false;
    const typed = e.draft.trim();
    return !!e.status || (!!typed && !!validateAmount(typed, { digits: currencyFractionDigits(order.currency) }));
  });
}

/**
 * The price saves of one order, kept per line: saving one line never forgets that another one failed. A failed line keeps
 * what was typed until it is saved or reverted, or until Load latest.
 */
export function usePriceSaves(orderId: string) {
  const { mutateAsync } = usePutLine(orderId);
  const [edits, setEdits] = useState<Edits>({});
  // The same as `edits`, readable before the next render: Place may be clicked right after the blur that starts a save.
  const ref = useRef<Edits>({});
  const seq = useRef(0);
  const update = useCallback((lineId: string, change: (e: PriceEdit | undefined) => PriceEdit | undefined) => {
    const next = { ...ref.current };
    const e = change(next[lineId]);
    if (e) next[lineId] = e;
    else delete next[lineId];
    ref.current = next;
    setEdits(next);
  }, []);
  const clear = () => {
    ref.current = {};
    setEdits({});
  };
  const lock = useOrderLock(orderId, undefined, clear);
  // Load latest elsewhere on the page also settles the rejected prices.
  useOnUnlock(lock.locked, clear);

  const type = (line: VendorOrderLine, draft: string, seen: SeenOrder) => {
    if (!ref.current[line.id] && draft === (line.unitPrice ?? '')) return;
    update(line.id, (e) => ({ ...e, draft, typedOn: e?.typedOn ?? seen }));
  };
  /** Shows the saved price again; a save already on its way stays tracked. */
  const revert = (lineId: string) => update(lineId, (e) => (e?.status === 'pending' ? { ...e, draft: e.sent!, typedOn: undefined } : undefined));
  const save = (line: VendorOrderLine, body: LineBody, version: number) => {
    const n = ++seq.current;
    const sent = body.unitPrice ?? '';
    update(line.id, (e) => ({ draft: e?.draft ?? sent, sent, status: 'pending', base: e?.typedOn, seq: n }));
    // Only the latest save of a line decides what becomes of it.
    mutateAsync({ line, body, version }).then(
      () => update(line.id, (e) => (e?.seq !== n ? e : e.draft.trim() === sent ? undefined : { draft: e.draft, typedOn: e.typedOn })),
      (error: unknown) => update(line.id, (e) => (e?.seq !== n ? e : { ...e, status: 'failed', error, typedOn: e.typedOn ?? e.base })),
    );
  };

  return { edits, lock, type, revert, save, unsavedNow: (order: VendorOrder) => priceUnsaved(order, ref.current) };
}

export type PriceSaves = ReturnType<typeof usePriceSaves>;
