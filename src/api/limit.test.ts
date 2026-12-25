import { describe, expect, it, vi } from 'vitest';
import { limitConcurrency } from './limit';

/** A task that runs until the test settles it. */
function pending() {
  let resolve!: (v: string) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { task: vi.fn(() => promise), resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('limitConcurrency', () => {
  it('runs at most `max` at once and the rest in order as slots free up', async () => {
    const limit = limitConcurrency(2);
    const [a, b, c, d] = [pending(), pending(), pending(), pending()];
    const results = [a, b, c, d].map((p) => limit(p.task));
    await tick();
    expect([a, b, c, d].map((p) => p.task.mock.calls.length)).toEqual([1, 1, 0, 0]);
    b.resolve('b');
    await tick();
    expect([c.task.mock.calls.length, d.task.mock.calls.length]).toEqual([1, 0]);
    a.resolve('a');
    c.resolve('c');
    d.resolve('d');
    expect(await Promise.all(results)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('frees the slot of a failed task', async () => {
    const limit = limitConcurrency(1);
    const [a, b] = [pending(), pending()];
    const first = limit(a.task);
    const second = limit(b.task);
    a.reject(new Error('boom'));
    await expect(first).rejects.toThrow('boom');
    b.resolve('b');
    expect(await second).toBe('b');
  });

  it('never runs a request aborted while queued or before, and keeps the others moving', async () => {
    const limit = limitConcurrency(1);
    const [a, b, c, d] = [pending(), pending(), pending(), pending()];
    const controller = new AbortController();
    const first = limit(a.task);
    const second = limit(b.task, controller.signal);
    const third = limit(c.task);
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    await expect(limit(d.task, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    a.resolve('a');
    c.resolve('c');
    expect([await first, await third]).toEqual(['a', 'c']);
    expect(b.task).not.toHaveBeenCalled();
    expect(d.task).not.toHaveBeenCalled();
  });
});
