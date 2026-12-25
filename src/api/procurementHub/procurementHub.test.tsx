import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { fakeApi } from '../../test/fakeApi';
import { unlockConflict, writeVersioned } from '../versioned';
import { invalidateHub } from './cache';
import { requests } from './client';
import { keys } from './keys';

describe('requests', () => {
  it('builds the query string without the unset values and sends JSON', async () => {
    const { procurementHub, calls } = fakeApi({ 'GET /batches': { items: [] }, 'POST /teams': {} });
    const api = requests(procurementHub);
    await api.get('/batches', { query: { q: 'a b', teamId: undefined, limit: 25 } });
    await api.post('/teams', { name: 'x' });
    expect(calls[0]!.query.toString()).toBe('q=a+b&limit=25');
    expect(calls[0]!.headers.authorization).toBe('Bearer token');
    expect(calls[1]).toMatchObject({ service: 'procurementHub', body: { name: 'x' } });
    expect(calls[1]!.headers['content-type']).toBe('application/json');
  });
});

describe('invalidateHub', () => {
  it('marks every query of this backend stale and no other', async () => {
    const qc = new QueryClient();
    const mine = [keys.me, keys.team('t1'), ['/procurementHub/vendors', { includeInactive: true }]];
    const theirs = [['/partbook/me'], ['/partbook/parts']];
    [...mine, ...theirs].forEach((k) => qc.setQueryData(k, {}));
    await invalidateHub(qc);
    expect(mine.map((k) => qc.getQueryState(k)?.isInvalidated)).toEqual(mine.map(() => true));
    expect(theirs.map((k) => qc.getQueryState(k)?.isInvalidated)).toEqual(theirs.map(() => false));
  });
});

describe('writeVersioned with deletes and reloads', () => {
  const send = (key: string, version: number, result: { version: number } | void) => {
    let sent = '';
    return writeVersioned(key, version, async (h) => {
      sent = h['If-Match'];
      return result;
    }).then(() => sent);
  };
  it('forgets the written version once the record is deleted', async () => {
    await send('r', 3, { version: 4 });
    await send('r', 1, undefined);
    expect(await send('r', 1, { version: 2 })).toBe('"1"');
  });
  it('sends the reloaded version after a conflict, even a lower one', async () => {
    await send('r2', 3, { version: 4 });
    const { ApiError } = await import('@team6083/ui');
    await expect(writeVersioned('r2', 3, async () => Promise.reject(new ApiError(412, 'version_conflict', '', {})))).rejects.toThrow();
    unlockConflict('r2');
    expect(await send('r2', 1, { version: 2 })).toBe('"1"');
  });
});
