/** The part of the Web Locks API the app uses: exclusive locks, held until the callback's promise settles or `release`. */
export function fakeLocks() {
  const held = new Set<string>();
  const waiting = new Map<string, (() => void)[]>();
  const release = (name: string) => {
    held.delete(name);
    waiting.get(name)?.shift()?.();
  };
  return {
    held,
    release,
    request(name: string, { signal }: { signal: AbortSignal }, callback: () => Promise<unknown>) {
      return new Promise((resolve, reject) => {
        const grant = () => {
          if (signal.aborted) return release(name);
          held.add(name);
          callback().then(resolve, reject).finally(() => release(name));
        };
        if (!held.has(name)) return grant();
        const queue = waiting.get(name) ?? [];
        waiting.set(name, queue);
        queue.push(grant);
        signal.addEventListener('abort', () => {
          const i = queue.indexOf(grant);
          if (i >= 0) queue.splice(i, 1);
          reject(signal.reason);
        });
      });
    },
  } as unknown as LockManager & { held: Set<string>; release: (name: string) => void };
}
