import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { apiError, renderWithApi } from '../../test/fakeApi';
import { PartsPage } from './PartsPage';

beforeAll(() => i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const CAT = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const SUB = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const TPL = 'cccccccccccccccccccccccc';
const category = (id: string, name: string, parentId: string | null, ancestorIds: string[]) => ({ id, name, parentId, ancestorIds, version: 1, description: '', createdAt: at, updatedAt: at });
const part = (id: string, name: string) => ({
  id, name, version: 1, description: '', categoryId: SUB, unit: null, trackingMode: 'quantity', isTemplate: false, variantOfId: null, isVirtual: false,
  isPurchaseable: true, isAssembly: false, status: 'active', parameters: [], effectiveParameters: [], missingParameters: [], createdAt: at, updatedAt: at,
});

const reference = {
  'GET /me': { sub: 's', name: 'Mia', isMaintainer: false, isAdmin: false },
  'GET /categories': { items: [category(CAT, 'Hardware', null, []), category(SUB, 'Screws', CAT, [CAT])] },
  [`GET /categories/${SUB}/parameters`]: { items: [{ templateId: TPL, required: false }] },
  [`GET /categories/${CAT}/parameters`]: { items: [] },
  'GET /parameter-templates': { items: [{ id: TPL, name: 'Length', type: 'number', unit: 'mm', choices: [], description: '', version: 1, createdAt: at, updatedAt: at }] },
  'GET /units': { items: [{ symbol: 'mm', category: 'length', aliases: [], isBase: false }] },
};

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

function page(initial: string, routes: Record<string, unknown>) {
  return renderWithApi(
    <MemoryRouter initialEntries={[initial]}>
      <Where />
      <Routes><Route path="/parts" element={<PartsPage />} /></Routes>
    </MemoryRouter>,
    { ...reference, ...routes },
  );
}
const where = () => screen.getByTestId('where').textContent;

describe('PartsPage', () => {
  it('turns the URL into the search request: API names, number filters with units, sort', async () => {
    const { calls } = page(`/parts?q=screw&categoryId=${SUB}&includeSubcategories=false&status=all&param.${TPL}.min=2 mm&param.${TPL}.max=1/2 in&sort=-updatedAt`, {
      'GET /parts': { items: [part('p1', 'M3 screw')], nextCursor: null },
    });
    expect(await screen.findByRole('link', { name: 'M3 screw' })).toBeTruthy();
    const q = calls.find((c) => c.path === '/parts')!.query;
    expect(Object.fromEntries(q)).toEqual({
      q: 'screw', categoryId: SUB, includeSubcategories: 'false', status: 'all', sort: '-updatedAt', [`param.${TPL}.min`]: '2 mm', [`param.${TPL}.max`]: '1/2 in',
    });
  });

  it('writes the search text into the URL once typing pauses, and searches with it', async () => {
    const { calls } = page('/parts', { 'GET /parts': { items: [], nextCursor: null } });
    await screen.findByText('No parts found.');
    fireEvent.change(screen.getByPlaceholderText('Search name, description or part numbers'), { target: { value: 'm3' } });
    await waitFor(() => expect(where()).toBe('/parts?q=m3'), { timeout: 2000 });
    await waitFor(() => expect(calls.some((c) => c.path === '/parts' && c.query.get('q') === 'm3')).toBe(true));
  });

  it('keeps the number filter of the chosen category in the URL', async () => {
    page(`/parts?categoryId=${SUB}`, { 'GET /parts': { items: [], nextCursor: null } });
    fireEvent.click(await screen.findByRole('button', { name: /Filter/ }));
    const min = await screen.findByLabelText('Length at least');
    fireEvent.change(min, { target: { value: '2 mm' } });
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${SUB}&param.${TPL}.min=2+mm`), { timeout: 2000 });
  });

  it('shows Load more while there is a next page and appends the next one', async () => {
    const { calls } = page('/parts', {
      'GET /parts': (_b: unknown, url: URL) =>
        url.searchParams.get('cursor') ? { items: [part('p2', 'Second')], nextCursor: null } : { items: [part('p1', 'First')], nextCursor: 'next' },
    });
    expect(await screen.findByRole('link', { name: 'First' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('link', { name: 'Second' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'First' })).toBeTruthy();
    expect(calls.filter((c) => c.path === '/parts').at(-1)!.query.get('cursor')).toBe('next');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows a filter error next to the parameter it is about', async () => {
    page(`/parts?categoryId=${SUB}&param.${TPL}=abc`, {
      'GET /parts': apiError(400, 'invalid_request', { fields: [{ field: `param.${TPL}`, code: 'invalid', message: 'x' }] }),
    });
    fireEvent.click(await screen.findByRole('button', { name: /Filter/ }));
    expect(await screen.findAllByText('This value is not valid.')).not.toHaveLength(0);
  });

  it('offers New part to maintainers only', async () => {
    page('/parts', { 'GET /parts': { items: [], nextCursor: null } });
    await screen.findByText('No parts found.');
    expect(screen.queryByRole('link', { name: /New part/ })).toBeNull();
  });
  it('offers New part to a maintainer', async () => {
    page('/parts', { 'GET /parts': { items: [], nextCursor: null }, 'GET /me': { sub: 's', name: 'Mia', isMaintainer: true, isAdmin: false } });
    expect(await screen.findByRole('link', { name: /New part/ })).toBeTruthy();
  });
});
