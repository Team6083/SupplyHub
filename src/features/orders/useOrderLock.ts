import { useEffect, useRef, type RefObject } from 'react';
import { orderKey } from '../../api/procurementHub/recordKeys';
import type { VendorOrder } from '../../api/procurementHub/types';
import { useReloadOrder } from '../../api/procurementHub/vendorOrders';
import { useLoadLatest } from '../../api/useLoadLatest';
import { isVersionConflict, unlockConflict } from '../../api/versioned';

/**
 * The conflict lock of one order, shared by everything that writes it (the order, its lines and its cost entries).
 * `apply` puts the latest order into the caller's form and `reset` clears its mutation's error. The last value can be
 * spread into ErrorAlert.
 */
export function useOrderLock(orderId: string, apply: (latest: VendorOrder) => void = () => {}, reset: () => void = () => {}) {
  const { locked, loading, loadLatest } = useLoadLatest(orderKey(orderId), useReloadOrder(orderId), apply, reset);
  return { locked, loadingLatest: loading, onLoadLatest: () => void loadLatest() };
}

/** Closing a dialog releases the lock its own write caused; a conflict met elsewhere on the page stays. */
export function releaseOrderLock(orderId: string, error: unknown): void {
  if (isVersionConflict(error)) unlockConflict(orderKey(orderId));
}

/**
 * For a dialog whose content holds the write: `close` is the dialog's onClose and releases the lock that write
 * caused; the content hands its error over with useReportError(error, ...). (The content itself stays mounted while
 * the dialog animates out, too late to do it.)
 */
export function useReleaseOnClose(orderId: string, onClose: () => void) {
  const error = useRef<unknown>(null);
  const close = () => {
    releaseOrderLock(orderId, error.current);
    error.current = null;
    onClose();
  };
  return { error, close };
}

export function useReportError(ref: RefObject<unknown>, error: unknown): void {
  useEffect(() => {
    ref.current = error;
  });
}

/** Runs `then` when the lock is released (Load latest anywhere on the page, or the dialog that caused it closing). */
export function useOnUnlock(locked: boolean, then: () => void): void {
  const was = useRef(locked);
  useEffect(() => {
    if (was.current && !locked) then();
    was.current = locked;
  });
}
