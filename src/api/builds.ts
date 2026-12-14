import { useSyncExternalStore } from 'react';

/** What a backend says about its own build in its response headers (display only; never compared with this app's). */
export interface BackendBuild {
  version: string | null;
  commit: string | null;
}

let builds: Readonly<Record<string, BackendBuild>> = {};
const listeners = new Set<() => void>();

/**
 * Remembers the build a backend reports in `X-App-Version` / `X-App-Commit`. The browser exposes these headers to
 * the app only when the backend's CORS lists them in Access-Control-Expose-Headers; without that both are null.
 */
export function recordBuild(service: string, res: Response): void {
  const version = res.headers.get('X-App-Version');
  const commit = res.headers.get('X-App-Commit');
  const prev = builds[service];
  if (prev && prev.version === version && prev.commit === commit) return;
  if (!version && !commit && prev) return; // an answer without the headers (e.g. a proxy error) keeps what was known
  builds = { ...builds, [service]: { version, commit } };
  listeners.forEach((l) => l());
}

export function resetBuilds(): void {
  builds = {};
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The builds of the backends seen so far, by service name. */
export function useBackendBuilds(): Readonly<Record<string, BackendBuild>> {
  return useSyncExternalStore(subscribe, () => builds);
}
