import { useEffect, useState } from 'react';
import { unlockConflict, useConflictLocked } from './versioned';

/**
 * The "Load latest" step after a version conflict. While the record is locked by a conflict nothing may be saved
 * (`locked`: disable Save); `loadLatest` refetches the record, hands it to `apply` (which replaces the form's input
 * and the version it will send) and only then unlocks, so the next save always starts from data the user has loaded.
 * A refetch that fails keeps the lock.
 */
export function useLoadLatest<T>(key: string, reload: () => Promise<T | undefined>, apply: (latest: T) => void, reset: () => void) {
  const locked = useConflictLocked(key);
  const [loading, setLoading] = useState(false);
  const loadLatest = async () => {
    setLoading(true);
    try {
      const latest = await reload();
      if (latest === undefined) return;
      apply(latest);
      unlockConflict(key);
      reset();
    } finally {
      setLoading(false);
    }
  };
  return { locked, loading, loadLatest };
}

/** For a form that is part of its page (no dialog or Cancel to release the lock): leaving it releases the lock. */
export function useUnlockOnLeave(key: string): void {
  useEffect(() => () => unlockConflict(key), [key]);
}
