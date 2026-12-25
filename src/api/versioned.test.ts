import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@team6083/ui';
import { ConflictLockedError, ifMatch, isVersionConflict, resetWrittenVersions, serial, unlockConflict, writeVersioned } from './versioned';

beforeEach(resetWrittenVersions);

describe('ifMatch', () => {
  it('quotes the version into a strong ETag', () => expect(ifMatch(4)).toEqual({ 'If-Match': '"4"' }));
  it('is never weak and never a wildcard', () => {
    const v = ifMatch(12)['If-Match'];
    expect(v).toMatch(/^"\d+"$/);
    expect(v.startsWith('W/')).toBe(false);
    expect(v).not.toBe('*');
  });
});

describe('isVersionConflict', () => {
  it('is true for any 412', () => {
    expect(isVersionConflict(new ApiError(412, 'version_conflict', 'x'))).toBe(true);
    expect(isVersionConflict(new ApiError(412, 'precondition_failed', 'x'))).toBe(true);
  });
  it('is true for a 409 with code version_conflict (an older spelling of the same answer)', () => {
    expect(isVersionConflict(new ApiError(409, 'version_conflict', 'x'))).toBe(true);
  });
  it('is false for every other error', () => {
    expect(isVersionConflict(new ApiError(409, 'invalid_transition', 'x'))).toBe(false);
    expect(isVersionConflict(new ApiError(409, 'duplicate', 'x'))).toBe(false);
    expect(isVersionConflict(new ApiError(428, 'if_match_required', 'x'))).toBe(false);
    expect(isVersionConflict(new ApiError(400, 'invalid_request', 'x'))).toBe(false);
    expect(isVersionConflict(new Error('x'))).toBe(false);
  });
});

describe('serial', () => {
  it('runs writes with the same key one after another, even after a failure', async () => {
    const order: string[] = [];
    const slow = serial('k', async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push('first');
      throw new Error('boom');
    });
    const next = serial('k', async () => {
      order.push('second');
      return 2;
    });
    await expect(slow).rejects.toThrow('boom');
    await expect(next).resolves.toBe(2);
    expect(order).toEqual(['first', 'second']);
  });
});

describe('writeVersioned', () => {
  const conflict = () => Promise.reject(new ApiError(412, 'version_conflict', 'x'));
  it('sends the version of the last write on the record to a write queued behind it', async () => {
    const sent: string[] = [];
    // Both writes are started with the version 3 the user loaded; the second must use what the first produced.
    const a = writeVersioned('r', 3, async (h) => (sent.push(h['If-Match']), { version: 4 }));
    const b = writeVersioned('r', 3, async (h) => (sent.push(h['If-Match']), { version: 5 }));
    await Promise.all([a, b]);
    expect(sent).toEqual(['"3"', '"4"']);
  });
  it('sends the newer version the user loaded (Load latest) over an older written one', async () => {
    await writeVersioned('r', 3, async () => ({ version: 4 }));
    const sent: string[] = [];
    await writeVersioned('r', 9, async (h) => (sent.push(h['If-Match']), { version: 10 }));
    expect(sent).toEqual(['"9"']);
  });
  it('does not remember a failed write', async () => {
    await expect(writeVersioned('r', 3, async () => Promise.reject(new ApiError(500, 'internal', 'x')))).rejects.toBeInstanceOf(ApiError);
    const sent: string[] = [];
    await writeVersioned('r', 3, async (h) => (sent.push(h['If-Match']), { version: 4 }));
    expect(sent).toEqual(['"3"']);
  });
  it('refuses every write on a record after a conflict until it is unlocked, and sends nothing meanwhile', async () => {
    await expect(writeVersioned('r', 3, conflict)).rejects.toBeInstanceOf(ApiError);
    const call = vi.fn(async () => ({ version: 5 }));
    await expect(writeVersioned('r', 4, call)).rejects.toBeInstanceOf(ConflictLockedError);
    expect(call).not.toHaveBeenCalled();
    // Other records are unaffected.
    await writeVersioned('other', 1, async () => ({ version: 2 }));
    unlockConflict('r');
    await writeVersioned('r', 4, call);
    expect(call).toHaveBeenCalledWith({ 'If-Match': '"4"' }, expect.any(Function));
  });
});

describe('writeVersioned: several requests and forms with an old base', () => {
  const sender = (sent: string[], version: number) => async (h: { 'If-Match': string }) => (sent.push(h['If-Match']), { version });

  it('remembers each successful step of a write that fails later', async () => {
    const failed = writeVersioned('r', 5, async (_h, wrote) => {
      wrote({ version: 6 });
      throw new ApiError(422, 'item_not_purchasable', 'x');
    });
    await expect(failed).rejects.toBeInstanceOf(ApiError);
    const sent: string[] = [];
    await writeVersioned('r', 5, sender(sent, 7));
    expect(sent).toEqual(['"6"']);
  });

  it('keeps the old base of a form that someone else wrote past before this session did', async () => {
    const sent: string[] = [];
    // A form is opened at 3; another person writes 4; this session then writes from 4.
    await writeVersioned('r', 4, sender(sent, 5));
    await writeVersioned('r', 5, sender(sent, 6));
    await writeVersioned('r', 3, sender(sent, 7));
    expect(sent).toEqual(['"4"', '"5"', '"3"']);
  });

  it('starts a new chain at a newer loaded version', async () => {
    const sent: string[] = [];
    await writeVersioned('r', 3, sender(sent, 4));
    // Someone else wrote 5; this session loaded 6 and writes from it.
    await writeVersioned('r', 6, sender(sent, 7));
    await writeVersioned('r', 3, sender(sent, 8));
    await writeVersioned('r', 6, sender(sent, 9));
    expect(sent.slice(0, 3)).toEqual(['"3"', '"6"', '"3"']);
  });
});
