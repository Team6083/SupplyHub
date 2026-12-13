import { useEffect, useState } from 'react';
import { withBase } from '../config';

/** How often the deployed version is looked up while the tab is visible. */
export const POLL_MS = 5 * 60_000;

/** The commit named by /version.json, or undefined when the file is missing or is not the build's (the SPA fallback answers HTML). */
export async function fetchDeployedCommit(fetchImpl: typeof fetch = fetch, url = withBase('/version.json')): Promise<string | undefined> {
  try {
    const res = await fetchImpl(url, { cache: 'no-cache' });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { commit?: unknown };
    return typeof body.commit === 'string' && body.commit.trim() !== '' ? body.commit.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the deployed build is a different one from the running one; an unknown running build (dev) never is. */
export const isOutdated = (running: string, deployed: string | undefined) => running !== 'unknown' && deployed !== undefined && deployed !== running;

/**
 * True once /version.json names another commit than this build's. Checked on mount, when the tab becomes visible
 * again and every few minutes, with `cache: 'no-cache'` so a CDN or browser copy is revalidated; it asks only the
 * front end's own deployment, never a backend.
 */
export function useVersionCheck(running: string = __APP_COMMIT__, pollMs = POLL_MS, fetchImpl?: typeof fetch): boolean {
  const [updated, setUpdated] = useState(false);
  useEffect(() => {
    if (running === 'unknown' || updated) return;
    let cancelled = false;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void fetchDeployedCommit(fetchImpl).then((deployed) => {
        if (!cancelled && isOutdated(running, deployed)) setUpdated(true);
      });
    };
    check();
    const timer = window.setInterval(check, pollMs);
    document.addEventListener('visibilitychange', check);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [running, pollMs, fetchImpl, updated]);
  return updated;
}
