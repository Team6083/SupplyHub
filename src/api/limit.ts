/**
 * A queue that lets at most `max` requests run at once, for queries a page starts one per row. A queued request whose
 * signal aborts is dropped without ever running; a running one is stopped by its own use of the signal. Either way, and
 * when it fails, its slot goes to the next in line.
 */
export function limitConcurrency(max: number) {
  let running = 0;
  const queue: (() => void)[] = [];

  const release = () => {
    const next = queue.shift();
    if (next) next(); // the slot passes on, so `running` stays
    else running--;
  };

  const acquire = (signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      if (running < max) {
        running++;
        return resolve();
      }
      const start = () => {
        signal?.removeEventListener('abort', abort);
        resolve();
      };
      const abort = () => {
        queue.splice(queue.indexOf(start), 1);
        reject(signal?.reason);
      };
      queue.push(start);
      signal?.addEventListener('abort', abort, { once: true });
    });

  return async <T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    await acquire(signal);
    try {
      return await task();
    } finally {
      release();
    }
  };
}
