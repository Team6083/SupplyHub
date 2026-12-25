import { ApiError } from '@team6083/ui';
import { useSyncExternalStore } from 'react';

/*
 * Versions (If-Match). Every write that changes an existing resource sends the strong, quoted ETag of the version
 * it read, taken from the resource's own `version` field: the cached record on a detail page, the row on a list
 * action. Never `*` and never a weak tag.
 */

/** The `If-Match` header parameter of a typed request (`headers`), for operations that declare it. */
export function ifMatch(version: number): { 'If-Match': string } {
  return { 'If-Match': `"${version}"` };
}

/** A stale write: any 412, or a 409 with code version_conflict (an older spelling of the same answer). */
export function isVersionConflict(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 412 || (err.status === 409 && err.code === 'version_conflict'));
}

const chains = new Map<string, Promise<unknown>>();

/**
 * Runs writes with the same key one after another, so each reads the version the previous one produced and quickly
 * editing a record several times never races itself into a version conflict.
 */
export function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (chains.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  chains.set(key, next);
  return next;
}

/**
 * This session's unbroken chain of writes, per record: `from` is the version its first write was sent with, `last`
 * the version its newest write produced. A write queued behind them must not use an older one.
 */
const written = new Map<string, { from: number; last: number }>();

/*
 * Conflict lock. After a version conflict on a record, nothing may be written to it until the user has loaded the
 * latest data (so a second Save can never silently overwrite the other person's change). The lock is set by the
 * write that conflicted and cleared by unlockConflict (Load latest, or leaving the page).
 */
let locked: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Raised instead of sending a write to a record that is locked by an unresolved conflict. */
export class ConflictLockedError extends ApiError {
  constructor() {
    super(412, 'version_conflict', 'Load the latest data before saving again.', {});
  }
}

export function unlockConflict(key: string): void {
  if (!locked.has(key)) return;
  // The next write starts from the data just loaded: a record deleted and made again counts its versions anew.
  written.delete(key);
  const next = new Set(locked);
  next.delete(key);
  locked = next;
  notify();
}

/** Whether the record's last write conflicted and the latest data has not been loaded yet. */
export function useConflictLocked(key: string): boolean {
  return useConflictLockedKeys().has(key);
}

/** Every record currently locked by a conflict (for lists whose rows each have their own record). */
export function useConflictLockedKeys(): ReadonlySet<string> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => locked,
  );
}

/** Forgets the written versions and locks (tests). */
export function resetWrittenVersions(): void {
  written.clear();
  chains.clear();
  locked = new Set();
  notify();
}

/**
 * One write on a record, queued behind earlier writes on it. `version` is the version of the data the user acted on
 * (the form's loaded data, or Load latest; never a background refetch). The version of this session's last write is
 * sent instead when it is newer and `version` is not older than the start of the session's chain of writes, so
 * successive writes of one session do not race themselves. An older `version` was loaded before someone else's
 * change, so it is sent as it is and the server refuses it. A record locked by a conflict is refused
 * (ConflictLockedError). `call` receives the `If-Match` header; a delete returns nothing. A `call` that makes several
 * requests passes the result of each successful one to `wrote`, so that a retry after a later failure does not
 * conflict with the user's own write.
 */
export function writeVersioned<T extends { version: number } | void>(
  key: string,
  version: number,
  call: (headers: { 'If-Match': string }, wrote: (result: { version: number }) => void) => Promise<T>,
): Promise<T> {
  return serial(key, async () => {
    if (locked.has(key)) throw new ConflictLockedError();
    const chain = written.get(key);
    const sent = chain && version >= chain.from ? Math.max(version, chain.last) : version;
    // Sending the version last written extends the chain; any other version starts a new one.
    const from = chain && sent === chain.last ? chain.from : sent;
    const wrote = (r: { version: number }) => void written.set(key, { from, last: r.version });
    try {
      const result = await call(ifMatch(sent), wrote);
      if (result) wrote(result);
      else written.delete(key); // deleted
      return result;
    } catch (err) {
      if (isVersionConflict(err)) {
        locked = new Set(locked).add(key);
        notify();
      }
      throw err;
    }
  });
}
