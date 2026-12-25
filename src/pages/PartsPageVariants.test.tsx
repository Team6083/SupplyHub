import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { meAnswer, renderWithApi } from '../test/fakeApi';
import { PartsPage } from './PartsPage';

vi.mock('../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(() => i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const CAT = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const TPL = 'cccccccccccccccccccccccc';
const SCREW = 'dddddddddddddddddddddddd';
const category = (id: string, name: string) => ({ id, name, parentId: null, ancestorIds: [], version: 1, description: '', createdAt: at, updatedAt: at });
const part = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, version: 1, description: '', categoryId: CAT, unit: null, trackingMode: 'quantity', isTemplate: false, variantOfId: null, variantParameters: [], isVirtual: false,
  isPurchaseable: true, isAssembly: false, status: 'active', parameters: [], effectiveParameters: [], missingParameters: [], createdAt: at, updatedAt: at, ...over,
});
const template = (total: number, matching: number) => part(SCREW, 'M3 screw', { isTemplate: true, variantCounts: { total, matching } });
const listOf = (...items: unknown[]) => ({ 'GET /parts': { items, nextCursor: null } });

function Where() {
  const l = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="where">{l.pathname + l.search}</p>
      <button type="button" onClick={() => void navigate(-1)}>Back</button>
    </>
  );
}

function page(initial: string, routes: Record<string, unknown>) {
  return renderWithApi(
    <MemoryRouter initialEntries={[initial]}>
      <Where />
      <Routes><Route path="/parts" element={<PartsPage />} /><Route path="/parts/:id" element={null} /></Routes>
    </MemoryRouter>,
    {
      'GET /me': meAnswer(),
      'GET /categories': { items: [category(CAT, 'Screws'), category(OTHER, 'Nuts')] },
      [`GET /categories/${CAT}/parameters`]: { items: [] },
      [`GET /categories/${OTHER}/parameters`]: { items: [] },
      'GET /parameter-templates': { items: [{ id: TPL, name: 'Length', type: 'number', unit: 'mm', choices: [], description: '', version: 1, createdAt: at, updatedAt: at }] },
      'GET /units': { items: [] },
      [`GET /parts/${SCREW}`]: part(SCREW, 'M3 screw', { isTemplate: true }),
      ...routes,
    },
  );
}
const where = () => screen.getByTestId('where').textContent;
const listQueries = (calls: { path: string; query: URLSearchParams }[]) => calls.filter((c) => c.path === '/parts').map((c) => c.query);
const row = async (name: string) => within((await screen.findByRole('link', { name })).closest('tr')!);

describe('PartsPage grouped variants: the request', () => {
  it.each([
    ['', 'true', null],
    ['?status=all&isTemplate=true', 'true', null],
    ['?variants=separate', null, null],
    ['?isTemplate=false', null, null],
    [`?variantOf=${SCREW}`, null, SCREW],
    [`?variantOf=${SCREW}&variants=separate`, null, SCREW],
    ['?variantOf=nope', 'true', null],
  ])('"%s" sends groupVariants %s and variantOf %s', async (search, group, variantOf) => {
    const { calls } = page(`/parts${search}`, listOf());
    await screen.findByText('No parts found.');
    const q = listQueries(calls).at(-1)!;
    expect(q.get('groupVariants')).toBe(group);
    expect(q.get('variantOf')).toBe(variantOf);
    expect(q.has('variants')).toBe(false);
  });
});

describe('PartsPage grouped variants: a template part row', () => {
  it.each([
    [5, 0, '5 variants'],
    [5, 5, '5 variants'],
    [5, 1, '1 of 5 variants match'],
    [5, 2, '2 of 5 variants match'],
    [1, 1, '1 variant'],
  ])('total %i, matching %i reads "%s", once: the Template badge goes', async (total, matching, text) => {
    page('/parts', listOf(template(total, matching)));
    const r = await row('M3 screw');
    expect(r.getByRole('link', { name: text })).toBeTruthy();
    expect(r.queryByText('Template')).toBeNull();
  });

  it('adds nothing without variants, and keeps the Template badge', async () => {
    page('/parts', listOf(template(0, 0)));
    const r = await row('M3 screw');
    expect(r.queryByRole('link', { name: /variant/ })).toBeNull();
    expect(r.getByText('Template')).toBeTruthy();
  });

  it('looks as before with a server that ignores groupVariants', async () => {
    page('/parts', listOf(part(SCREW, 'M3 screw', { isTemplate: true }), part('p2', 'M3 x 6', { variantOfId: SCREW })));
    expect((await row('M3 screw')).getByText('Template')).toBeTruthy();
    expect((await row('M3 x 6')).getByText('Variant')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /variant/i })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('writes the counts in zh-TW', async () => {
    await i18n.changeLanguage('zh-TW');
    try {
      page('/parts', listOf(template(5, 1), part('p2', 'Other', { isTemplate: true, variantCounts: { total: 3, matching: 3 } })));
      expect(await screen.findByRole('link', { name: '5 個變體中有 1 個符合' })).toBeTruthy();
      expect(screen.getByRole('link', { name: '3 個變體' })).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('links to the matching variants with the search, filters and sort, without the page', async () => {
    page(`/parts?q=screw&categoryId=${CAT}&status=all&param.${TPL}=6 mm&sort=-updatedAt&cursor=c1`, listOf(template(5, 1)));
    const href = (await screen.findByRole('link', { name: '1 of 5 variants match' })).getAttribute('href');
    expect(href).toBe(`/parts?q=screw&categoryId=${CAT}&status=all&variantOf=${SCREW}&sort=-updatedAt&param.${TPL}=6+mm`);
  });

  it('links to all variants keeping only the status filter when none matches', async () => {
    page(`/parts?q=screw&categoryId=${CAT}&status=all&isTemplate=true&param.${TPL}=6 mm`, listOf(template(5, 0)));
    const href = (await screen.findByRole('link', { name: '5 variants' })).getAttribute('href');
    expect(href).toBe(`/parts?categoryId=${CAT}&status=all&variantOf=${SCREW}`);
  });

  it('follows the link, not the row, and Back returns', async () => {
    page('/parts?q=screw', listOf(template(5, 1)));
    fireEvent.click(await screen.findByRole('link', { name: '1 of 5 variants match' }));
    await waitFor(() => expect(where()).toBe(`/parts?q=screw&variantOf=${SCREW}`));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(where()).toBe('/parts?q=screw'));
  });
});

describe('PartsPage variants of one part', () => {
  const variants = listOf(part('p2', 'M3 x 6', { variantOfId: SCREW }));

  it('names the part in a chip, without a Variant badge on every row; removing it keeps the other filters', async () => {
    const { calls } = page(`/parts?variantOf=${SCREW}&status=all`, variants);
    expect((await row('M3 x 6')).queryByText('Variant')).toBeNull();
    expect((await screen.findByRole('link', { name: 'Variants of M3 screw' })).getAttribute('href')).toBe(`/parts/${SCREW}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove filter: Variants of M3 screw' }));
    await waitFor(() => expect(where()).toBe('/parts?status=all'));
    await waitFor(() => expect(listQueries(calls).at(-1)!.get('groupVariants')).toBe('true'));
  });

  it('shows no chip, and no id, before the name is known', async () => {
    page(`/parts?variantOf=${SCREW}`, { ...variants, [`GET /parts/${SCREW}`]: () => new Promise(() => undefined) });
    await screen.findByRole('link', { name: 'M3 x 6' });
    expect(screen.queryByRole('group', { name: 'Applied filters' })).toBeNull();
    expect(document.body.textContent!.replace(where()!, '')).not.toContain(SCREW);
  });

  it('is dropped by Clear, which keeps the search and the category', async () => {
    page(`/parts?q=m3&categoryId=${CAT}&variantOf=${SCREW}`, variants);
    fireEvent.click(await screen.findByRole('button', { name: /Clear/ }));
    await waitFor(() => expect(where()).toBe(`/parts?q=m3&categoryId=${CAT}`));
  });

  it('is dropped when the category changes', async () => {
    page(`/parts?categoryId=${CAT}&variantOf=${SCREW}`, variants);
    const nav = within(await screen.findByRole('navigation', { name: 'Categories' }));
    fireEvent.click(await nav.findByRole('link', { name: 'Nuts' }));
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${OTHER}`));
  });

  it('does not offer separate rows', async () => {
    page(`/parts?variantOf=${SCREW}`, variants);
    fireEvent.click(await screen.findByRole('button', { name: /Filter/ }));
    await screen.findByText('Template part');
    expect(screen.queryByRole('checkbox', { name: 'List each variant separately' })).toBeNull();
  });
});

describe('PartsPage separate variant rows', () => {
  it('is off by default, goes into the URL, has a chip and is counted; its chip removes it', async () => {
    const { calls } = page('/parts', listOf());
    await screen.findByText('No parts found.');
    fireEvent.click(screen.getByRole('button', { name: /Filter/ }));
    const box = (await screen.findByRole('checkbox', { name: 'List each variant separately' })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(where()).toBe('/parts?variants=separate'));
    await waitFor(() => expect(listQueries(calls).at(-1)!.has('groupVariants')).toBe(false));
    expect(screen.getByRole('button', { name: /Filter\s*1/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: List each variant separately', hidden: true }));
    await waitFor(() => expect(where()).toBe('/parts'));
  });

  it('is removed by Clear', async () => {
    page('/parts?variants=separate', listOf());
    fireEvent.click(await screen.findByRole('button', { name: /Clear/ }));
    await waitFor(() => expect(where()).toBe('/parts'));
  });

  it('cannot be chosen while template parts are filtered out', async () => {
    page('/parts?isTemplate=false', listOf());
    fireEvent.click(await screen.findByRole('button', { name: /Filter/ }));
    expect(((await screen.findByRole('checkbox', { name: 'List each variant separately' })) as HTMLInputElement).disabled).toBe(true);
  });
});
