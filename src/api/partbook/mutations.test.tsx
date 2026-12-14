import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { apiError, renderWithApi } from '../../test/fakeApi';
import { getGetPartQueryKey, useGetPart, useListCompanies, useListParts } from './generated/endpoints';
import { unlockConflict, useConflictLocked } from '../versioned';
import { useCreateCompany, useUpdatePart } from './mutations';

beforeAll(() => i18n.changeLanguage('en'));

const part = (version: number, name: string) => ({ id: 'p1', version, name, categoryId: 'c', variantOfId: null });

function Probe() {
  const detail = useGetPart('p1');
  const list = useListParts({});
  const companies = useListCompanies({});
  const update = useUpdatePart('p1');
  return (
    <>
      <p data-testid="detail">{detail.data ? `${detail.data.name}@${detail.data.version}` : '-'}</p>
      <p data-testid="list">{list.data ? list.data.items.map((p) => p.name).join(',') : '-'}</p>
      <p data-testid="companies">{companies.data ? companies.data.items.length : '-'}</p>
      <button onClick={() => update.mutate({ version: detail.data!.version, patch: { name: 'B' } })}>rename</button>
      <button onClick={() => update.mutate({ version: detail.data!.version, patch: { name: 'C' } })}>rename again</button>
    </>
  );
}

describe('cache after a write', () => {
  it('puts the response into the resource, refetches only the lists that show it, and uses the new version next', async () => {
    let stored = part(1, 'A');
    const { calls, qc } = renderWithApi(<Probe />, {
      'GET /parts/p1': () => stored,
      'GET /parts': () => ({ items: [stored], nextCursor: null }),
      'GET /companies': { items: [], nextCursor: null },
      'PATCH /parts/p1': (body: unknown, _u: URL, h: Record<string, string>) => {
        stored = part(Number(h['if-match']!.replaceAll('"', '')) + 1, (body as { name: string }).name);
        return stored;
      },
    });
    await waitFor(() => expect(screen.getByTestId('detail').textContent).toBe('A@1'));
    await waitFor(() => expect(screen.getByTestId('companies').textContent).toBe('0'));
    const gets = () => calls.filter((c) => c.method === 'GET').map((c) => c.path);
    const detailFetches = gets().filter((p) => p === '/parts/p1').length;
    const companyFetches = gets().filter((p) => p === '/companies').length;

    fireEvent.click(screen.getByText('rename'));
    await waitFor(() => expect(screen.getByTestId('detail').textContent).toBe('B@2'));
    // the response itself is in the cache for the resource
    expect(qc.getQueryData(getGetPartQueryKey('p1'))).toMatchObject({ name: 'B', version: 2 });
    await waitFor(() => expect(screen.getByTestId('list').textContent).toBe('B'));
    // the list was refetched; the detail was not (setQueryData), and unrelated lists were not touched
    expect(gets().filter((p) => p === '/parts/p1').length).toBe(detailFetches);
    expect(gets().filter((p) => p === '/companies').length).toBe(companyFetches);

    fireEvent.click(screen.getByText('rename again'));
    await waitFor(() => expect(screen.getByTestId('detail').textContent).toBe('C@3'));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.headers['if-match'])).toEqual(['"1"', '"2"']);
  });

  it('after a conflict sends nothing more until Load latest, even though the refetched cache has the newer version', async () => {
    let stored = part(2, 'Theirs');
    function C() {
      const detail = useGetPart('p1');
      const update = useUpdatePart('p1');
      const locked = useConflictLocked('part:p1');
      return (
        <>
          <p data-testid="d">{detail.data ? `${detail.data.name}@${detail.data.version}` : '-'}</p>
          <p data-testid="e">{update.error ? `${(update.error as { status?: number }).status ?? update.error.name}` : '-'}</p>
          <p data-testid="l">{String(locked)}</p>
          <button onClick={() => update.mutate({ version: 1, patch: { name: 'Mine' } })}>save</button>
          <button onClick={() => { unlockConflict('part:p1'); update.reset(); }}>unlock</button>
        </>
      );
    }
    const { calls } = renderWithApi(<C />, {
      'GET /parts/p1': () => stored,
      'PATCH /parts/p1': (_b: unknown, _u: URL, h: Record<string, string>) => {
        if (h['if-match'] !== `"${stored.version}"`) return apiError(412, 'version_conflict');
        stored = part(stored.version + 1, 'Mine');
        return stored;
      },
    });
    await waitFor(() => expect(screen.getByTestId('d').textContent).toBe('Theirs@2'));
    fireEvent.click(screen.getByText('save'));
    await waitFor(() => expect(screen.getByTestId('l').textContent).toBe('true'));
    // the conflict refetches the part in the background
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET' && c.path === '/parts/p1').length).toBeGreaterThan(1));
    fireEvent.click(screen.getByText('save'));
    await waitFor(() => expect(screen.getByTestId('e').textContent).not.toBe('-'));
    expect(calls.filter((c) => c.method === 'PATCH').length).toBe(1);
    fireEvent.click(screen.getByText('unlock'));
    await waitFor(() => expect(screen.getByTestId('l').textContent).toBe('false'));
  });

  it('adds a created company to the company lists only', async () => {
    function P() {
      const companies = useListCompanies({});
      const parts = useListParts({});
      const create = useCreateCompany();
      return (
        <>
          <p data-testid="c">{companies.data?.items.length ?? '-'}</p>
          <p data-testid="p">{parts.data?.items.length ?? '-'}</p>
          <button onClick={() => create.mutate({ name: 'Acme', aliases: [], website: null, description: '', defaultCurrency: null, isSupplier: true, isManufacturer: false })}>add</button>
        </>
      );
    }
    let n = 0;
    const { calls } = renderWithApi(<P />, {
      'GET /companies': () => ({ items: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: 'x', version: 1 })), nextCursor: null }),
      'GET /parts': { items: [], nextCursor: null },
      'POST /companies': () => { n++; return { id: 'c0', name: 'Acme', version: 1 }; },
    });
    await waitFor(() => expect(screen.getByTestId('c').textContent).toBe('0'));
    const partFetches = calls.filter((c) => c.path === '/parts').length;
    fireEvent.click(screen.getByText('add'));
    await waitFor(() => expect(screen.getByTestId('c').textContent).toBe('1'));
    expect(calls.filter((c) => c.path === '/parts').length).toBe(partFetches);
  });
});
