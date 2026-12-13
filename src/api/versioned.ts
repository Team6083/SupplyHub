import { ApiError } from '@team6083/ui';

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

/** The newest version this session wrote, per record: a write queued behind it must not use an older one. */
const written = new Map<string, number>();

/** Forgets the written versions (tests). */
export function resetWrittenVersions(): void {
  written.clear();
  chains.clear();
}

/**
 * One write on a record, queued behind earlier writes on it. `read` returns the record's version as the UI knows it
 * when the write runs (the cached record, or the list row the user acted on); the newer of that and the version of
 * this session's last write on the record is sent. `call` receives the `If-Match` header.
 */
export function writeVersioned<T extends { version: number }>(
  key: string,
  read: () => number | undefined,
  call: (headers: { 'If-Match': string }) => Promise<T>,
): Promise<T> {
  return serial(key, async () => {
    const version = Math.max(read() ?? 0, written.get(key) ?? 0);
    const result = await call(ifMatch(version));
    written.set(key, result.version);
    return result;
  });
}
