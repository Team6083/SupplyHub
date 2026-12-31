import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { apiError, meAnswer, renderWithApi } from '../test/fakeApi';
import { PartNewPage } from './PartNewPage';
import { PartsPage } from './PartsPage';

vi.mock('../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(() => i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const CAT = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const SUB = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const TPL = 'cccccccccccccccccccccccc';
const category = (id: string, name: string, parentId: string | null, ancestorIds: string[]) => ({ id, name, parentId, ancestorIds, version: 1, description: '', createdAt: at, updatedAt: at });
const part = (id: string, name: string) => ({
  id, name, version: 1, description: '', categoryId: SUB, unit: null, trackingMode: 'quantity', isTemplate: false, variantOfId: null, variantParameters: [], isVirtual: false,
  isPurchaseable: true, isAssembly: false, status: 'active', parameters: [], effectiveParameters: [], missingParameters: [], createdAt: at, updatedAt: at,
});

const reference = {
  'GET /me': meAnswer(),
  'GET /categories': { items: [category(CAT, 'Hardware', null, []), category(SUB, 'Screws', CAT, [CAT])] },
  [`GET /categories/${SUB}/parameters`]: { items: [{ templateId: TPL, required: false }] },
  [`GET /categories/${CAT}/parameters`]: { items: [] },
  'GET /parameter-templates': { items: [{ id: TPL, name: 'Length', type: 'number', unit: 'mm', choices: [], description: '', version: 1, createdAt: at, updatedAt: at }] },
  'GET /units': { items: [{ symbol: 'mm', category: 'length', aliases: [], isBase: false }] },
};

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
      <Routes><Route path="/parts" element={<PartsPage />} /></Routes>
    </MemoryRouter>,
    { ...reference, ...routes },
  );
}
const where = () => screen.getByTestId('where').textContent;

describe('PartsPage', () => {
  it('warns about the missing required parameters the server reports', async () => {
    const missingParameters = [{ templateId: TPL }];
    page('/parts', { 'GET /parts': { items: [{ ...part('p1', 'M3 screw'), missingParameters }, { ...part('p2', 'Screw template'), isTemplate: true }], nextCursor: null } });
    const row = async (name: string) => within((await screen.findByRole('link', { name })).closest('tr')!);
    expect((await row('M3 screw')).getByRole('img', { name: '1 required parameter missing' })).toBeTruthy();
    expect((await row('Screw template')).queryByRole('img', { name: /missing/ })).toBeNull();
  });

  it.each([
    ['keeps a slot in every row once one has an image', [{ url: 'https://images.example.org/a.png', alt: 'A', source: 'own' }], 2, 1],
    ['has no slot when no row has an image', [], 0, 0],
  ])('%s', async (_, effectiveImages, slots, images) => {
    page('/parts', { 'GET /parts': { items: [{ ...part('p1', 'M3 screw'), effectiveImages }, part('p2', 'M4 screw')], nextCursor: null } });
    await screen.findByRole('link', { name: 'M3 screw' });
    const table = screen.getByRole('table');
    expect(table.querySelectorAll('[data-part-image]')).toHaveLength(slots);
    // Decorative beside the name.
    expect([...table.querySelectorAll('img')].map((i) => i.getAttribute('alt'))).toEqual(Array(images).fill(''));
  });

  it('turns the URL into the search request: API names, number filters with units, sort', async () => {
    const { calls } = page(`/parts?q=screw&categoryId=${SUB}&includeSubcategories=false&status=all&param.${TPL}.min=2 mm&param.${TPL}.max=1/2 in&sort=-updatedAt`, {
      'GET /parts': { items: [part('p1', 'M3 screw')], nextCursor: null },
    });
    expect(await screen.findByRole('link', { name: 'M3 screw' })).toBeTruthy();
    const q = calls.find((c) => c.path === '/parts')!.query;
    expect(Object.fromEntries(q)).toEqual({
      q: 'screw', categoryId: SUB, includeSubcategories: 'false', status: 'all', groupVariants: 'true', sort: '-updatedAt', include: 'manufacturerParts', limit: '25', [`param.${TPL}.min`]: '2 mm', [`param.${TPL}.max`]: '1/2 in',
    });
  });

  it('writes the search text into the URL once typing pauses, and searches with it', async () => {
    const { calls } = page('/parts', { 'GET /parts': { items: [], nextCursor: null } });
    await screen.findByText('No parts found.');
    fireEvent.change(screen.getByPlaceholderText('Search name, MPN, SKU or barcode'), { target: { value: 'm3' } });
    await waitFor(() => expect(where()).toBe('/parts?q=m3'), { timeout: 2000 });
    await waitFor(() => expect(calls.some((c) => c.path === '/parts' && c.query.get('q') === 'm3')).toBe(true));
  });

  it('takes no search text longer than the API accepts', async () => {
    page('/parts', { 'GET /parts': { items: [], nextCursor: null } });
    const box = (await screen.findByPlaceholderText('Search name, MPN, SKU or barcode')) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'x'.repeat(201) } });
    expect(box.value).toHaveLength(200);
  });

  it('keeps the number filter of the chosen category in the URL', async () => {
    page(`/parts?categoryId=${SUB}`, { 'GET /parts': { items: [], nextCursor: null } });
    fireEvent.click(await screen.findByRole('button', { name: /Filter/ }));
    const min = await screen.findByLabelText('Length at least');
    fireEvent.change(min, { target: { value: '2 mm' } });
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${SUB}&param.${TPL}.min=2+mm`), { timeout: 2000 });
  });

  it('pages by cursor with the page in the URL: Next, Previous, and a changed filter starts over', async () => {
    const { calls } = page('/parts', {
      'GET /parts': (_b: unknown, url: URL) => {
        const cursor = url.searchParams.get('cursor');
        return cursor === 'c2' ? { items: [part('p3', 'Third')], nextCursor: null }
          : cursor === 'c1' ? { items: [part('p2', 'Second')], nextCursor: 'c2' }
          : { items: [part('p1', 'First')], nextCursor: 'c1' };
      },
    });
    expect(await screen.findByRole('link', { name: 'First' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByRole('link', { name: 'Second' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'First' })).toBeNull(); // a page, not an appended list
    expect(where()).toBe('/parts?cursor=c1');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByRole('link', { name: 'Third' })).toBeTruthy();
    expect(where()).toBe('/parts?cursor=c1&cursor=c2');
    expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.filter((c) => c.path === '/parts').at(-1)!.query.get('cursor')).toBe('c2');

    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(await screen.findByRole('link', { name: 'Second' })).toBeTruthy();
    expect(where()).toBe('/parts?cursor=c1');
    // Page 2 changing the search text goes back to the first page.
    fireEvent.change(screen.getByPlaceholderText('Search name, MPN, SKU or barcode'), { target: { value: 'x' } });
    await waitFor(() => expect(where()).toBe('/parts?q=x'), { timeout: 2000 });
  });

  it('opens a shared link on its page, and Previous works from it', async () => {
    page('/parts?cursor=c1', {
      'GET /parts': (_b: unknown, url: URL) => (url.searchParams.get('cursor') ? { items: [part('p2', 'Second')], nextCursor: null } : { items: [part('p1', 'First')], nextCursor: 'c1' }),
    });
    expect(await screen.findByRole('link', { name: 'Second' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(await screen.findByRole('link', { name: 'First' })).toBeTruthy();
    expect(where()).toBe('/parts');
  });

  it('shows a filter error next to the parameter it is about', async () => {
    page(`/parts?categoryId=${SUB}&param.${TPL}=abc`, {
      'GET /parts': apiError(400, 'invalid_request', { fields: [{ field: `param.${TPL}`, code: 'invalid', message: 'x' }] }),
    });
    fireEvent.click(await screen.findByRole('button', { name: /Filter/ }));
    expect(await screen.findAllByText('This value is not valid.')).not.toHaveLength(0);
  });

  it('shows the no-access page when the list is denied', async () => {
    page('/parts', { 'GET /parts': apiError(403, 'missing_role') });
    expect(await screen.findByText('No access to the part catalog')).toBeTruthy();
  });

  it('offers New part to maintainers only', async () => {
    page('/parts', { 'GET /parts': { items: [], nextCursor: null } });
    await screen.findByText('No parts found.');
    expect(screen.queryByRole('link', { name: /New part/ })).toBeNull();
  });
  it('offers New part to a maintainer', async () => {
    page('/parts', { 'GET /parts': { items: [], nextCursor: null }, 'GET /me': meAnswer({ isMaintainer: true }) });
    expect(await screen.findByRole('link', { name: /New part/ })).toBeTruthy();
  });
});

describe('the create dialog opened by URL', () => {
  const open = (url: string, over: Record<string, unknown> = {}) =>
    renderWithApi(
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/parts/new" element={<PartNewPage />} /></Routes>
      </MemoryRouter>,
      {
        ...reference,
        'GET /me': meAnswer({ isMaintainer: true }),
        'GET /parts': { items: [], nextCursor: null },
        'GET /parts/p1': { ...part('p1', 'Screw template'), isTemplate: true, variantParameters: [TPL] },
        [`GET /categories/${SUB}/parameters`]: { items: [{ templateId: TPL, required: true }] },
        ...over,
      },
    );

  /** The variant dialog open with a typed name; `refetch` then asks for everything again, the template answering `next`. */
  async function typing() {
    const template = { ...part('p1', 'Screw template'), isTemplate: true, variantParameters: [TPL] };
    let answer: unknown = template;
    const { qc } = open('/parts/new?variantOf=p1', { 'GET /parts/p1': () => answer });
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText<HTMLInputElement>(/^Name/);
    fireEvent.change(name, { target: { value: 'Mine' } });
    const refetch = (next: unknown) => act(async () => { answer = next; await qc.invalidateQueries(); });
    return { dialog, name, refetch };
  }

  it('keeps the variant dialog, with the error in it, when a refetch of the template part fails', async () => {
    const { dialog, name, refetch } = await typing();
    await refetch(apiError(500, 'internal_error'));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(name.isConnected).toBe(true);
    expect(name.value).toBe('Mine');
  });

  it.each([
    ['is gone', apiError(404, 'not_found'), 'Page not found'],
    ['may no longer be seen', apiError(403, 'missing_role'), 'No access to the part catalog'],
  ])('replaces the page when the template part %s', async (_, answer, title) => {
    const { name, refetch } = await typing();
    await refetch(answer);
    expect(await screen.findByText(title)).toBeTruthy();
    expect(name.isConnected).toBe(false);
  });

  it('asks a variant for what its template part lists', async () => {
    open('/parts/new?variantOf=p1');
    expect(await within(await screen.findByRole('dialog')).findByLabelText('Length')).toBeTruthy();
  });

  it('asks a plain new part for no parameters', async () => {
    const { qc } = open('/parts/new');
    const dialog = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(dialog.queryByRole('group', { name: 'Parameters' })).toBeNull();
  });
});

describe('PartsPage externally managed parts', () => {
  it('marks them by name without asking for the source', async () => {
    const managed = { ...part('p1', 'M3 screw'), managedBy: { source: 'lib', key: 'm3', path: 'parts/m3.yaml' } };
    const { calls } = page('/parts', { 'GET /parts': { items: [managed, { ...part('p2', 'M4 screw'), managedBy: null }, part('p3', 'M5 screw')], nextCursor: null } });
    const badge = await screen.findByTitle('parts/m3.yaml');
    expect(badge.textContent).toBe('Managed in git');
    expect(screen.getAllByText('Managed in git')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Managed in git' })).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/external-sources'))).toBe(false);
  });
});

describe('PartsPage category navigation', () => {
  const none = { 'GET /parts': { items: [], nextCursor: null } };
  const tree = async () => within(await screen.findByRole('navigation', { name: 'Categories' }));

  it('selects a category: parameter filters and the page go, other filters stay, and Back returns', async () => {
    const { calls } = page(`/parts?categoryId=${SUB}&status=all&param.${TPL}.min=2&sort=param.${TPL}&cursor=c1`, none);
    const nav = await tree();
    fireEvent.click(await nav.findByRole('link', { name: 'Hardware' }));
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${CAT}&status=all`));
    await waitFor(() => expect(calls.some((c) => c.path === '/parts' && c.query.get('categoryId') === CAT && !c.query.has('cursor'))).toBe(true));
    expect(nav.getByRole('link', { name: 'Hardware' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(nav.getByRole('link', { name: 'All categories' }));
    await waitFor(() => expect(where()).toBe('/parts?status=all'));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${CAT}&status=all`));
  });

  it('starts collapsed, and expanding does not select', async () => {
    page('/parts', none);
    const nav = await tree();
    const toggle = await nav.findByRole('button', { name: 'Subcategories of Hardware' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(nav.queryByRole('link', { name: 'Screws' })).toBeNull();
    fireEvent.click(toggle);
    expect(nav.getByRole('link', { name: 'Screws' })).toBeTruthy();
    expect(where()).toBe('/parts');
  });

  it('opens the ancestors of the category in a shared link, and shows its path', async () => {
    page(`/parts?categoryId=${SUB}`, none);
    const nav = await tree();
    expect((await nav.findByRole('link', { name: 'Screws' })).getAttribute('aria-current')).toBe('page');
    const toggle = nav.getByRole('button', { name: 'Subcategories of Hardware' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(nav.queryByRole('link', { name: 'Screws' })).toBeNull();
    const path = within(screen.getByRole('navigation', { name: 'Category path' }));
    expect(path.getByRole('link', { name: 'All categories' }).getAttribute('href')).toBe('/parts');
    fireEvent.click(path.getByRole('link', { name: 'Hardware' }));
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${CAT}`));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Category path' })).getByRole('link', { name: 'All categories' }));
    await waitFor(() => expect(where()).toBe('/parts'));
    expect(screen.queryByRole('navigation', { name: 'Category path' })).toBeNull();
  });

  it('narrows the tree by name', async () => {
    page('/parts', none);
    const nav = await tree();
    await nav.findByRole('link', { name: 'Hardware' });
    const box = nav.getByRole('searchbox', { name: 'Find a category' });
    fireEvent.change(box, { target: { value: 'scr' } });
    expect(nav.getByRole('link', { name: 'Screws' })).toBeTruthy();
    expect(nav.getByRole('link', { name: 'Hardware' })).toBeTruthy();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(nav.getByText('No matches')).toBeTruthy();
    expect(nav.queryByRole('link', { name: 'Hardware' })).toBeNull();
  });

  it('keeps the list when the categories fail', async () => {
    page('/parts', { 'GET /categories': apiError(500, 'internal'), 'GET /parts': { items: [part('p1', 'M3 screw')], nextCursor: null } });
    expect(await screen.findByRole('link', { name: 'M3 screw' })).toBeTruthy();
    expect(await (await tree()).findByRole('alert')).toBeTruthy();
  });

  it('closes the drawer once a category is chosen', async () => {
    page('/parts', none);
    await screen.findByText('No parts found.');
    // The button is for narrow windows: the test window counts as wide.
    fireEvent.click(screen.getByRole('button', { name: 'Categories', hidden: true }));
    const dialog = await screen.findByRole('dialog', { name: 'Categories' });
    fireEvent.click(await within(dialog).findByRole('link', { name: 'Hardware' }));
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${CAT}`));
    await waitFor(() => expect(dialog.getAttribute('data-state')).toBe('closed'));
  });
});

describe('PartsPage subcategory links', () => {
  const none = { 'GET /parts': { items: [], nextCursor: null } };
  const row = (name: string) => screen.findByRole('navigation', { name: `Subcategories of ${name}` });
  const anyRow = () => screen.queryByRole('navigation', { name: /^Subcategories of/ });
  const loaded = async () => within(await screen.findByRole('navigation', { name: 'Categories' })).findByRole('link', { name: 'Hardware' });

  it('links the subcategories of the category, keeping the search and filters; none for a leaf', async () => {
    page(`/parts?q=m3&categoryId=${CAT}&status=all&cursor=c1`, none);
    const link = within(await row('Hardware')).getByRole('link', { name: 'Screws' });
    expect(link.getAttribute('href')).toBe(`/parts?q=m3&categoryId=${SUB}&status=all`);
    fireEvent.click(link);
    await waitFor(() => expect(where()).toBe(`/parts?q=m3&categoryId=${SUB}&status=all`));
    expect(anyRow()).toBeNull();
  });

  it('goes down one level at a time', async () => {
    const MACHINE = 'dddddddddddddddddddddddd';
    const machine = category(MACHINE, 'Machine screws', SUB, [CAT, SUB]);
    page(`/parts?categoryId=${CAT}`, { ...none, 'GET /categories': { items: [...reference['GET /categories'].items, machine] }, [`GET /categories/${MACHINE}/parameters`]: { items: [] } });
    const first = within(await row('Hardware'));
    expect(first.queryByRole('link', { name: 'Machine screws' })).toBeNull();
    fireEvent.click(first.getByRole('link', { name: 'Screws' }));
    fireEvent.click(within(await row('Screws')).getByRole('link', { name: 'Machine screws' }));
    await waitFor(() => expect(where()).toBe(`/parts?categoryId=${MACHINE}`));
    expect(anyRow()).toBeNull();
  });

  it('shows none without a category', async () => {
    page('/parts', none);
    await loaded();
    expect(anyRow()).toBeNull();
  });

  it('is there when the list fails', async () => {
    page(`/parts?categoryId=${CAT}`, { 'GET /parts': apiError(500, 'internal') });
    expect(within(await row('Hardware')).getByRole('link', { name: 'Screws' })).toBeTruthy();
  });

  it('collapses again in another category', async () => {
    const ten = (prefix: string, name: string, parentId: string, ancestorIds: string[]) =>
      Array.from({ length: 10 }, (_, i) => category(`${prefix.repeat(23)}${i}`, `${name} ${i}`, parentId, ancestorIds));
    const GROUP = `${'e'.repeat(23)}0`;
    const items = [category(CAT, 'Hardware', null, []), ...ten('e', 'Group', CAT, [CAT]), ...ten('f', 'Kind', GROUP, [CAT, GROUP])];
    page(`/parts?categoryId=${CAT}`, { ...none, 'GET /categories': { items }, [`GET /categories/${GROUP}/parameters`]: { items: [] } });
    const first = within(await row('Hardware'));
    expect(first.getAllByRole('link')).toHaveLength(8);
    fireEvent.click(first.getByRole('button', { name: 'Show more' }));
    expect(first.getAllByRole('link')).toHaveLength(10);
    fireEvent.click(first.getByRole('link', { name: 'Group 0' }));
    const second = within(await row('Group 0'));
    expect(second.getAllByRole('link')).toHaveLength(8);
    expect(second.getByRole('button', { name: 'Show more' }).getAttribute('aria-expanded')).toBe('false');
  });
});

describe('PartsPage category sidebar', () => {
  const none = { 'GET /parts': { items: [], nextCursor: null } };
  const KEY = 'sh.categorySidebar';
  const unpin = () => screen.queryByRole('button', { name: 'Collapse category sidebar' });
  const pin = () => screen.queryByRole('button', { name: 'Pin category sidebar' });
  // The rail's button says whether the panel is open. jsdom has no layout, so the drawer's button (below `lg`, and
  // without `aria-controls`) is there too.
  const rail = () => screen.getAllByRole('button', { name: 'Categories', hidden: true }).find((b) => b.hasAttribute('aria-controls'))!;
  const isOpen = () => rail().getAttribute('aria-expanded') === 'true';
  const panel = () => document.getElementById(rail().getAttribute('aria-controls')!)!;
  const mouse = { pointerType: 'mouse' };
  const enter = (el: Element) => fireEvent.pointerOver(el, mouse);
  const leave = (el: Element) => fireEvent.pointerOut(el, mouse);
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  /** An unpinned page with its categories loaded; the timers are fake from here on. */
  async function unpinned() {
    window.localStorage.setItem(KEY, 'unpinned');
    page('/parts', none);
    await screen.findByText('No parts found.');
    await within(panel()).findByRole('link', { name: 'Hardware', hidden: true });
    vi.useFakeTimers();
  }

  beforeEach(() => window.localStorage.clear());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is pinned by default, without taking the focus', async () => {
    page('/parts', none);
    await screen.findByText('No parts found.');
    expect(unpin()).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Categories' })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it('collapses to a closed rail, is remembered over a remount, and docks again from the panel', async () => {
    const first = page('/parts', none);
    await screen.findByText('No parts found.');
    fireEvent.click(unpin()!);
    expect(unpin()).toBeNull();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(rail());
    expect(window.localStorage.getItem(KEY)).toBe('unpinned');
    first.unmount();

    page('/parts', none);
    await screen.findByText('No parts found.');
    expect(unpin()).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Categories' })).toBeNull();
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(rail());
    fireEvent.click(pin()!);
    expect(document.activeElement).toBe(unpin());
    expect(window.localStorage.getItem(KEY)).toBe('pinned');
  });

  it('opens and closes on hover, each after a delay', async () => {
    await unpinned();
    const margin = screen.getByTestId('category-rail-margin');
    enter(margin);
    wait(50);
    leave(margin);
    wait(500);
    expect(isOpen()).toBe(false); // passing over it

    enter(margin);
    wait(119);
    expect(isOpen()).toBe(false);
    wait(1);
    expect(isOpen()).toBe(true);

    leave(panel());
    wait(299);
    enter(panel());
    wait(500);
    expect(isOpen()).toBe(true); // came back in time
    leave(panel());
    wait(300);
    expect(isOpen()).toBe(false);
  });

  it('stays open while the keyboard focus is in it; Escape and leaving it close it', async () => {
    await unpinned();
    enter(rail());
    wait(200);
    const search = within(panel()).getByRole('searchbox');
    act(() => search.focus());
    leave(panel());
    wait(1000);
    expect(isOpen()).toBe(true);

    fireEvent.keyDown(search, { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(rail());
    // The focus left on the rail's button does not hold it open afterwards.
    enter(rail());
    wait(200);
    leave(rail());
    wait(300);
    expect(isOpen()).toBe(false);

    fireEvent.click(rail());
    act(() => within(panel()).getByRole('searchbox').focus());
    act(() => screen.getByRole('button', { name: 'Back' }).focus());
    expect(isOpen()).toBe(false);
  });

  it('opens and closes by its button, by a tap too, and by a press outside', async () => {
    await unpinned();
    const tap = () => {
      fireEvent.pointerOver(rail(), { pointerType: 'touch' });
      fireEvent.pointerDown(rail(), { pointerType: 'touch' });
      fireEvent.pointerOut(rail(), { pointerType: 'touch' });
      fireEvent.click(rail());
    };
    tap();
    wait(1000);
    expect(isOpen()).toBe(true);
    tap();
    wait(1000);
    expect(isOpen()).toBe(false);
    tap();
    fireEvent.pointerDown(document.body);
    expect(isOpen()).toBe(false);

    // A click on the rail that hovering has just opened keeps it; the next one closes it, and it stays closed.
    enter(rail());
    wait(200);
    fireEvent.click(rail());
    expect(isOpen()).toBe(true);
    fireEvent.click(rail());
    enter(rail());
    wait(500);
    expect(isOpen()).toBe(false);
  });

  it('closes once a category is chosen, and hovering opens it again only after the pointer has left', async () => {
    await unpinned();
    enter(rail());
    wait(200);
    fireEvent.click(within(panel()).getByRole('link', { name: 'Hardware' }));
    expect(isOpen()).toBe(false);
    expect(where()).toBe(`/parts?categoryId=${CAT}`);
    enter(rail());
    wait(500);
    expect(isOpen()).toBe(false);
    leave(rail());
    enter(rail());
    wait(200);
    expect(isOpen()).toBe(true);
  });

  it('is pinned when the storage holds junk', async () => {
    window.localStorage.setItem(KEY, '{"nonsense"');
    page('/parts', none);
    await screen.findByText('No parts found.');
    expect(unpin()).toBeTruthy();
  });

  it('is pinned, and still collapses, when the storage is unavailable', async () => {
    const fail = () => {
      throw new Error('denied');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(fail);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);
    page('/parts', none);
    await screen.findByText('No parts found.');
    fireEvent.click(unpin()!);
    expect(unpin()).toBeNull();
  });
});

describe('PartsPage applied filters', () => {
  it('keeps both of two filters that are typed at nearly the same time', async () => {
    page(`/parts?categoryId=${SUB}&param.${TPL}.min=1 mm`, { 'GET /parts': { items: [], nextCursor: null } });
    fireEvent.click(await screen.findByRole('button', { name: /Filter/ }));
    fireEvent.change(await screen.findByLabelText('Length at least'), { target: { value: '10 mm' } });
    fireEvent.change(screen.getByLabelText('Length at most'), { target: { value: '20 mm' } });
    await waitFor(() => expect(where()).toContain('.max='));
    expect(new URLSearchParams(where()!.split('?')[1]).get(`param.${TPL}.min`)).toBe('10 mm');
  });

  const none = { 'GET /parts': { items: [], nextCursor: null } };

  it('shows nothing without applied filters, the category included', async () => {
    page(`/parts?categoryId=${SUB}`, none);
    await screen.findByText('No parts found.');
    expect(screen.queryByRole('group', { name: 'Applied filters' })).toBeNull();
  });

  it('removes one filter at a time, and Clear keeps the text and the category', async () => {
    page(`/parts?q=m3&categoryId=${SUB}&includeSubcategories=false&trackingMode=serialized&param.${TPL}.min=10 mm&param.${TPL}.max=20`, none);
    const chips = async () => within(await screen.findByRole('group', { name: 'Applied filters' }));
    await (await chips()).findByText('Length ≥ 10 mm');
    expect((await chips()).getByText('Length ≤ 20')).toBeTruthy();
    expect((await chips()).getByText('Without subcategories')).toBeTruthy();
    fireEvent.click((await chips()).getByRole('button', { name: 'Remove filter: Length ≥ 10 mm' }));
    await waitFor(() => expect(where()).toBe(`/parts?q=m3&categoryId=${SUB}&includeSubcategories=false&trackingMode=serialized&param.${TPL}.max=20`));
    fireEvent.click((await chips()).getByRole('button', { name: 'Remove filter: Tracking: Serialized' }));
    await waitFor(() => expect(where()).toBe(`/parts?q=m3&categoryId=${SUB}&includeSubcategories=false&param.${TPL}.max=20`));
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(where()).toBe(`/parts?q=m3&categoryId=${SUB}`));
  });
});

describe('PartsPage rows', () => {
  it.each([
    ['all categories', '/parts', true],
    ['a category with subcategories', `/parts?categoryId=${CAT}`, true],
    ['one without them', `/parts?categoryId=${SUB}`, false],
    ['subcategories left out', `/parts?categoryId=${CAT}&includeSubcategories=false`, false],
  ])('has a category column only when it can differ: %s', async (_, url, shown) => {
    page(url, { 'GET /parts': { items: [part('p1', 'M3 screw')], nextCursor: null } });
    await screen.findByRole('link', { name: 'M3 screw' });
    await waitFor(() => expect(screen.queryAllByRole('columnheader', { name: 'Category' })).toHaveLength(shown ? 1 : 0));
  });

  it('links the category to its list, keeping the search and filters, without opening the part', async () => {
    page('/parts?q=m3&status=all&cursor=c1', { 'GET /parts': { items: [part('p1', 'M3 screw')], nextCursor: null } });
    const link = await within((await screen.findByRole('link', { name: 'M3 screw' })).closest('tr')!).findByRole('link', { name: 'Screws' });
    expect(link.getAttribute('href')).toBe(`/parts?q=m3&categoryId=${SUB}&status=all`);
    expect(link.getAttribute('title')).toBe('Hardware / Screws');
    fireEvent.click(link);
    await waitFor(() => expect(where()).toBe(`/parts?q=m3&categoryId=${SUB}&status=all`));
  });

  it('marks only parts that cannot be bought, and names a unit only when the part has one', async () => {
    page('/parts', { 'GET /parts': { items: [part('p1', 'M3 screw'), { ...part('p2', 'Cable'), isPurchaseable: false, unit: 'm' }], nextCursor: null } });
    const row = async (name: string) => within((await screen.findByRole('link', { name })).closest('tr')!);
    expect((await row('Cable')).getByText('Not purchaseable')).toBeTruthy();
    expect((await row('Cable')).getByText('Unit: m')).toBeTruthy();
    expect((await row('M3 screw')).queryByText(/urchaseable|Unit|pieces/)).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Unit' })).toBeNull();
  });
});

describe('PartsPage manufacturer parts', () => {
  const mp = (id: string, company: string, mpn: string) => ({ id, mpn, company: { id: `k-${id}`, name: company } });
  const three = [mp('m1', 'Acme', 'AA-1'), mp('m2', 'Globex', 'GX-200-ZN'), mp('m3', 'Initech', 'IN-3')];
  const rows = (items: unknown[]) => ({ 'GET /parts': { items, nextCursor: null } });
  const row = async (name: string) => (await screen.findByRole('link', { name })).closest('tr')!;

  it('shows the first maker with its MPN, and all of them behind "+N more"', async () => {
    page('/parts', rows([{ ...part('p1', 'M3 screw'), manufacturerParts: three }]));
    const r = await row('M3 screw');
    expect(r.textContent).toContain('Acme · AA-1');
    expect(r.textContent).not.toContain('GX-200-ZN');
    fireEvent.click(within(r).getByRole('button', { name: '+2 more: Manufacturer parts' }));
    const all = await screen.findByRole('dialog', { name: 'Manufacturer parts' });
    expect(all.textContent).toBe('Acme · AA-1Globex · GX-200-ZNInitech · IN-3');
    expect(where()).toBe('/parts'); // opening it does not open the part
  });

  it('links each company to its page, in the row and behind "+N more", without opening the part', async () => {
    page('/parts', rows([{ ...part('p1', 'M3 screw'), manufacturerParts: three }]));
    const r = within(await row('M3 screw'));
    expect(r.getByRole('link', { name: 'Acme' }).getAttribute('href')).toBe('/companies/k-m1');
    expect(r.queryByRole('link', { name: 'AA-1' })).toBeNull();
    fireEvent.click(r.getByRole('button', { name: /\+2 more/ }));
    const link = within(await screen.findByRole('dialog')).getByRole('link', { name: 'Globex' });
    expect(link.getAttribute('href')).toBe('/companies/k-m2');
    fireEvent.click(link);
    await waitFor(() => expect(where()).toBe('/companies/k-m2'));
  });

  it('follows a company link in the row, not the row', async () => {
    page('/parts', rows([{ ...part('p1', 'M3 screw'), manufacturerParts: three }]));
    fireEvent.click(within(await row('M3 screw')).getByRole('link', { name: 'Acme' }));
    await waitFor(() => expect(where()).toBe('/companies/k-m1'));
  });

  it('puts the manufacturer part that the search text matched first', async () => {
    page('/parts?q=200-zn', rows([{ ...part('p1', 'M3 screw'), manufacturerParts: three }]));
    const r = await row('M3 screw');
    expect(r.textContent).toContain('Globex · GX-200-ZN');
    expect(r.textContent).not.toContain('AA-1');
    fireEvent.click(within(r).getByRole('button', { name: /\+2 more/ }));
    expect((await screen.findByRole('dialog')).textContent).toBe('Globex · GX-200-ZNAcme · AA-1Initech · IN-3');
  });

  it.each([['empty', []], ['missing (the older API)', undefined]])('shows nothing when the list is %s', async (_, manufacturerParts) => {
    page('/parts', rows([{ ...part('p1', 'M3 screw'), manufacturerParts }]));
    const r = await row('M3 screw');
    expect(r.textContent).not.toContain('·');
    expect(within(r).queryByRole('button')).toBeNull();
  });

  it('searches with one request: no lookups of manufacturer or supplier parts', async () => {
    const { calls, qc } = page('/parts?q=af-m3', rows([]));
    await screen.findByText('No parts found.');
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(calls.filter((c) => c.path === '/parts').map((c) => c.query.get('q'))).toEqual(['af-m3']);
    expect(calls.some((c) => c.path === '/manufacturer-parts' || c.path === '/supplier-parts')).toBe(false);
  });
});
