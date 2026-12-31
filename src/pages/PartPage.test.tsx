import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { chooseMenuItem, closeMenu, openRowMenu, rowWith } from '../test/dataTable';
import { apiError, meAnswer, noAccessAnswer, renderWithApi } from '../test/fakeApi';
import { PartPage } from './PartPage';

vi.mock('../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(() => i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const CAT = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const TPL = 'cccccccccccccccccccccccc';
const base = {
  id: 'p1', version: 7, name: 'M3 screw', description: '', categoryId: CAT, unit: null, trackingMode: 'quantity', isTemplate: false, variantOfId: null, variantParameters: [],
  isVirtual: false, isPurchaseable: true, isAssembly: false, status: 'active', parameters: [], effectiveParameters: [], missingParameters: [], createdAt: at, updatedAt: at,
};
const withLength = (version: number, value: string) => ({
  ...base, version, parameters: [{ templateId: TPL, value, unit: 'mm' }], effectiveParameters: [{ templateId: TPL, value, unit: 'mm', source: 'own', required: false }],
});

const reference = {
  'GET /me': meAnswer({ isMaintainer: true }),
  'GET /categories': { items: [{ id: CAT, name: 'Screws', parentId: null, ancestorIds: [], version: 1, description: '', createdAt: at, updatedAt: at }] },
  [`GET /categories/${CAT}/parameters`]: { items: [{ templateId: TPL, required: false }] },
  'GET /parameter-templates': { items: [{ id: TPL, name: 'Length', type: 'number', unit: 'mm', choices: [], description: '', version: 1, createdAt: at, updatedAt: at }] },
  'GET /units': { items: [{ symbol: 'mm', category: 'length', aliases: [], isBase: false }, { symbol: 'in', category: 'length', aliases: [], isBase: false }] },
  'GET /parts/p1/manufacturer-parts': { items: [] },
  'GET /parts/p1/supplier-parts': { items: [] },
};

function page(routes: Record<string, unknown>) {
  return renderWithApi(
    <MemoryRouter initialEntries={['/parts/p1']}>
      <Routes><Route path="/parts/:id" element={<PartPage />} /></Routes>
    </MemoryRouter>,
    { ...reference, ...routes },
  );
}

describe('PartPage', () => {
  // A required parameter without a value in both cases: only what the server reports decides the mark.
  it.each([
    ['reported on a template part', true, [{ templateId: TPL }], 1],
    ['not reported', false, [], 0],
  ])('marks a missing required parameter from missingParameters (%s)', async (_, isTemplate, missingParameters, count) => {
    page({
      'GET /parts/p1': { ...base, isTemplate, missingParameters },
      'GET /parts/p1/variants': { items: [], nextCursor: null },
      [`GET /categories/${CAT}/parameters`]: { items: [{ templateId: TPL, required: true }] },
    });
    const section = within(await screen.findByRole('region', { name: 'Parameters' }));
    await section.findAllByText('Length');
    expect(section.queryAllByText('Missing')).toHaveLength(count);
  });

  it('links every category of the part\'s path to its list, without "All categories"', async () => {
    const category = (id: string, name: string, parentId: string | null) => ({ id, name, parentId, ancestorIds: parentId ? [parentId] : [], version: 1, description: '', createdAt: at, updatedAt: at });
    page({ 'GET /parts/p1': base, 'GET /categories': { items: [category('top', 'Hardware', null), category(CAT, 'Screws', 'top')] } });
    const path = within(await screen.findByRole('navigation', { name: 'Category path' }));
    expect(path.getAllByRole('link').map((l) => [l.textContent, l.getAttribute('href')])).toEqual([['Hardware', '/parts?categoryId=top'], ['Screws', `/parts?categoryId=${CAT}`]]);
  });

  it('shows the id of an unknown category as text', async () => {
    page({ 'GET /parts/p1': base, 'GET /categories': { items: [] } });
    expect(await screen.findByText(CAT)).toBeTruthy();
    expect(screen.queryByRole('link', { name: CAT })).toBeNull();
  });

  it('leads to the part list of a template part\'s variants once it has some', async () => {
    page({ 'GET /parts/p1': { ...base, isTemplate: true }, 'GET /parts/p1/variants': { items: [{ ...base, id: 'p2', name: 'M3 x 6', variantOfId: 'p1' }], nextCursor: null } });
    expect((await screen.findByRole('link', { name: 'Show in part list' })).getAttribute('href')).toBe(`/parts?categoryId=${CAT}&status=all&variantOf=p1`);
  });

  it('offers no variant list without variants', async () => {
    page({ 'GET /parts/p1': { ...base, isTemplate: true }, 'GET /parts/p1/variants': { items: [], nextCursor: null } });
    await screen.findByText('No variants.');
    expect(screen.queryByRole('link', { name: 'Show in part list' })).toBeNull();
  });

  it('sets a parameter value with the part\'s version and shows the response without a manual reload', async () => {
    let current: Record<string, unknown> = base;
    const { calls } = page({
      'GET /parts/p1': () => current,
      [`PUT /parts/p1/parameters/${TPL}`]: (body: unknown) => (current = withLength(8, (body as { value: string }).value)),
    });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    fireEvent.click((await within(await screen.findByRole('region', { name: 'Parameters' })).findAllByRole('button', { name: /actions/i }))[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Set value' }));
    fireEvent.change(await screen.findByLabelText('Length'), { target: { value: '12' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit Length' })).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toEqual({ value: '12', unit: 'mm' });
    expect(put.headers['if-match']).toBe('"7"');
    expect(await screen.findByText('12 mm')).toBeTruthy();
  });

  it('asks before deactivating, then sends the part\'s version', async () => {
    let current: Record<string, unknown> = base;
    const { calls } = page({
      'GET /parts/p1': () => current,
      'POST /parts/p1/deactivate': () => (current = { ...base, version: 8, status: 'inactive' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/parts/p1/deactivate')).toBe(true));
    expect(calls.find((c) => c.path === '/parts/p1/deactivate')!.headers['if-match']).toBe('"7"');
    expect((await screen.findAllByText('Inactive')).length).toBeGreaterThan(0);
  });

  it('keeps the edit input on a version conflict, and Load latest replaces it', async () => {
    let current: Record<string, unknown> = base;
    const { calls } = page({
      'GET /parts/p1': () => current,
      'PATCH /parts/p1': () => apiError(412, 'version_conflict', { version: 8 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'M3 pan screw' } });
    current = { ...base, version: 8, name: 'M3 cheese screw' };
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('This was changed by someone else.')).toBeTruthy();
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('M3 pan screw');
    // Save stays off until Load latest, whatever the background refetch brought.
    await waitFor(() => expect(calls.filter((c) => c.path === '/parts/p1' && c.method === 'GET').length).toBeGreaterThan(1));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(alert).getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('M3 cheese screw'));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });

  it('still offers Load latest after leaving the page with a conflict unresolved and coming back', async () => {
    const current = { ...base, version: 8, name: 'M3 cheese screw' };
    const routes = { 'GET /parts/p1': () => current, 'PATCH /parts/p1': () => apiError(412, 'version_conflict') };
    page(routes);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('This was changed by someone else.');
    cleanup(); // left with the browser's Back button, not Cancel

    page(routes);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('This was changed by someone else.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(alert).getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('M3 cheese screw');
  });

  it('a conflict elsewhere on the part (a parameter) locks the edit form, which then offers Load latest itself', async () => {
    let current: Record<string, unknown> = withLength(7, '10');
    page({
      'GET /parts/p1': () => current,
      [`DELETE /parts/p1/parameters/${TPL}`]: () => apiError(412, 'version_conflict'),
    });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    fireEvent.click(within(await screen.findByRole('region', { name: 'Parameters' })).getAllByRole('button', { name: /actions/i })[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Clear value' }));
    await screen.findByText('This was changed by someone else.');
    current = { ...withLength(8, '11'), name: 'M3 cheese screw' };

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = await screen.findByRole('dialog', { name: 'Edit part' });
    expect((within(form).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(form).getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect((within(form).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('M3 cheese screw');
  });

  it('a manufacturer part row stays locked after a conflict, with Load latest in its section, also after coming back', async () => {
    const m = { id: 'm1', version: 1, partId: 'p1', companyId: 'c1', mpn: 'X-1', url: null, description: '', status: 'active' };
    const routes = {
      'GET /parts/p1': base,
      'GET /parts/p1/manufacturer-parts': () => ({ items: [{ ...m, version: 2 }] }),
      'GET /companies/c1': { id: 'c1', version: 1, name: 'Acme', aliases: [], website: null, description: '', defaultCurrency: null, isSupplier: false, isManufacturer: true },
      'POST /manufacturer-parts/m1/deactivate': () => apiError(412, 'version_conflict'),
    };
    page(routes);
    await screen.findByText('X-1');
    const section = () => screen.getByRole('region', { name: 'Manufacturer parts' });
    fireEvent.click(within(section()).getAllByRole('button', { name: /row actions|actions/i })[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    await within(section()).findByText('This was changed by someone else.');
    cleanup();

    page(routes);
    await screen.findByText('X-1');
    await within(section()).findByText('This was changed by someone else.');
    fireEvent.click(within(section()).getAllByRole('button', { name: /row actions|actions/i })[0]!);
    expect((await screen.findByRole('menuitem', { name: 'Deactivate' })).getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(within(section()).getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(within(section()).queryByText('This was changed by someone else.')).toBeNull());
  });

  it('shows the no-access page when the part itself is denied', async () => {
    page({ 'GET /parts/p1': apiError(403, 'forbidden') });
    expect(await screen.findByText('No access to the part catalog')).toBeTruthy();
  });

  it('hides the catalog sections but keeps the page when the backend\'s /me says 403', async () => {
    page({ 'GET /parts/p1': base, 'GET /me': apiError(403, 'missing_role') });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    await waitFor(() => expect(screen.queryByText('Parameters')).toBeNull());
    expect(screen.queryByText('Manufacturer parts')).toBeNull();
    expect(screen.queryByText('No access to the part catalog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('hides the catalog sections and the write actions when /me says allowed: false', async () => {
    const { qc } = page({ 'GET /parts/p1': base, 'GET /me': noAccessAnswer() });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    for (const name of ['Parameters', 'Manufacturer parts', 'Supplier parts']) expect(screen.queryByRole('region', { name })).toBeNull();
    expect(screen.queryByText('No access to the part catalog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('shows an error with a retry in the sections when /me fails otherwise, while the part still shows', async () => {
    page({ 'GET /parts/p1': base, 'GET /me': apiError(503, 'upstream_unavailable') });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows no write actions to a plain user', async () => {
    page({ 'GET /parts/p1': base, 'GET /me': meAnswer() });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    for (const name of ['Edit', 'Deactivate', 'Add manufacturer part', 'Add supplier part']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('shows "not found" for an unknown part', async () => {
    page({ 'GET /parts/p1': apiError(404, 'not_found') });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});

describe('PartPage when a refetch of the part fails', () => {
  /** The edit dialog open with a typed name; `refetch` then asks for everything again, the part answering `next`. */
  async function typing() {
    let answer: unknown = base;
    const { qc } = page({ 'GET /parts/p1': () => answer });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const name = await screen.findByLabelText<HTMLInputElement>(/^Name/);
    fireEvent.change(name, { target: { value: 'Mine' } });
    const refetch = (next: unknown) => act(async () => { answer = next; await qc.invalidateQueries(); });
    return { name, refetch };
  }

  it('keeps the page and the open form, with the error, until a refetch succeeds', async () => {
    const { name, refetch } = await typing();
    await refetch(apiError(500, 'internal_error'));
    expect(await screen.findByRole('alert', { hidden: true })).toBeTruthy();
    expect(name.isConnected).toBe(true);
    expect(name.value).toBe('Mine');
    await refetch(base);
    await waitFor(() => expect(screen.queryByRole('alert', { hidden: true })).toBeNull());
    expect(name.isConnected).toBe(true);
    expect(name.value).toBe('Mine');
  });

  it('replaces the page when the part is gone', async () => {
    const { name, refetch } = await typing();
    await refetch(apiError(404, 'not_found'));
    expect(await screen.findByRole('heading', { name: 'Page not found', hidden: true })).toBeTruthy();
    expect(name.isConnected).toBe(false);
  });

  it('replaces the page when the user lost access', async () => {
    const { name, refetch } = await typing();
    await refetch(apiError(403, 'missing_role'));
    expect(await screen.findByText('No access to the part catalog')).toBeTruthy();
    expect(name.isConnected).toBe(false);
  });

  it('keeps the input and the lock when Load latest cannot fetch the part', async () => {
    let answer: unknown = base;
    const { calls, qc } = page({ 'GET /parts/p1': () => answer, 'PATCH /parts/p1': () => apiError(412, 'version_conflict') });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const name = await screen.findByLabelText<HTMLInputElement>(/^Name/);
    fireEvent.change(name, { target: { value: 'Mine' } });
    answer = apiError(500, 'internal_error');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const load = await within(screen.getByRole('dialog', { name: 'Edit part' })).findByRole('button', { name: 'Load latest' });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    const gets = () => calls.filter((c) => c.method === 'GET' && c.path === '/parts/p1').length;
    const before = gets();
    await act(async () => { fireEvent.click(load); });
    await waitFor(() => expect(gets()).toBeGreaterThan(before));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(name.value).toBe('Mine');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('PartPage image', () => {
  const url = 'https://images.example.org/screw.png';
  const image = (source: 'own' | 'template', alt: string | null = null) => ({ effectiveImages: [{ url, alt, source }] });

  it('shows the part\'s own image, linked, with its alt text', async () => {
    page({ 'GET /parts/p1': { ...base, ...image('own', 'Pan head') } });
    const img = await screen.findByRole('img', { name: 'Pan head' });
    expect(img.getAttribute('src')).toBe(url);
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
    const link = screen.getByRole('link', { name: 'Open the full image in a new tab: Pan head' });
    expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual([url, '_blank', 'noopener noreferrer']);
    expect(screen.queryByText('Image of the template part')).toBeNull();
  });

  it('says when the image is the template part\'s, and falls back to the name for its alt', async () => {
    page({ 'GET /parts/p1': { ...base, variantOfId: 't1', ...image('template') }, 'GET /parts/t1': { ...base, id: 't1', isTemplate: true } });
    expect((await screen.findByRole('img', { name: 'M3 screw' })).getAttribute('src')).toBe(url);
    expect(screen.getByText('Image of the template part')).toBeTruthy();
  });

  it.each([
    ['without the field (the older API)', {}],
    ['with an empty list', { effectiveImages: [] }],
    ['with a link that is not https', { effectiveImages: [{ url: 'http://images.example.org/a.png', alt: null, source: 'own' }] }],
  ])('has no image box %s', async (_, over) => {
    page({ 'GET /parts/p1': { ...base, ...over } });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    expect(document.querySelector('[data-part-image]')).toBeNull();
  });

  it('shows a placeholder for an image that fails to load', async () => {
    page({ 'GET /parts/p1': { ...base, ...image('own', 'Pan head') } });
    fireEvent.error(await screen.findByRole('img', { name: 'Pan head' }));
    expect(screen.getByRole('img', { name: 'Pan head' }).tagName).not.toBe('IMG');
  });

  it('puts a server error about the link under its field, and removes a cleared image', async () => {
    const { calls } = page({
      'GET /parts/p1': { ...base, images: [{ url, alt: 'Pan head' }], ...image('own', 'Pan head') },
      'PATCH /parts/p1': apiError(400, 'invalid_request', { fields: [{ field: 'images[0].url', code: 'invalid', message: 'x' }] }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit part' }));
    const link = dialog.getByLabelText('Image link') as HTMLInputElement;
    expect(link.value).toBe(url);
    fireEvent.change(link, { target: { value: `${url}?2` } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(link.getAttribute('aria-invalid')).toBe('true'));
    fireEvent.change(link, { target: { value: '' } });
    expect(dialog.queryByLabelText('Image description')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'PATCH')[1]!.body).toEqual({ images: [] });
  });
});

describe('PartPage "New variant" parameters', () => {
  const [LEN, DIA, MAT, NOTE] = ['len', 'dia', 'mat', 'note'];
  const template = (id: string, name: string, type: string, unit: string | null) => ({ id, name, type, unit, choices: [], description: '', version: 1, createdAt: at, updatedAt: at });
  // The variants fill in the note (not required) and the diameter; length is required, without a value and not listed.
  const open = async (routes: Record<string, unknown> = {}) => {
    const api = page({
      'GET /parts/p1': { ...base, isTemplate: true, variantParameters: [NOTE, DIA], effectiveParameters: [{ templateId: MAT, value: 'Steel', unit: null, source: 'own', required: true }] },
      'GET /parts/p1/variants': { items: [], nextCursor: null },
      [`GET /categories/${CAT}/parameters`]: { items: [{ templateId: LEN, required: true }, { templateId: DIA, required: true }, { templateId: MAT, required: true }, { templateId: NOTE, required: false }] },
      'GET /parameter-templates': { items: [template(LEN, 'Length', 'number', 'mm'), template(DIA, 'Diameter', 'number', 'mm'), template(MAT, 'Material', 'text', null), template(NOTE, 'Note', 'text', null)] },
      'POST /parts': { ...base, id: 'p2', version: 1 },
      ...routes,
    });
    fireEvent.click(await screen.findByRole('button', { name: 'New variant' }));
    const dialog = within(await screen.findByRole('dialog'));
    const group = within(await dialog.findByRole('group', { name: 'Parameters' }));
    fireEvent.change(dialog.getByLabelText(/^Name/), { target: { value: 'M3 x 6' } });
    const save = async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.calls.some((c) => c.method === 'POST')).toBe(true));
      return api.calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    };
    return { dialog, group, save };
  };

  it('asks for exactly what the template part lists, in its order, and sends the filled one with its unit', async () => {
    const { group, save } = await open();
    expect(group.getAllByRole('textbox').map((i) => i.closest('[data-part="root"]')!.querySelector('label')!.textContent)).toEqual(['Note', 'Diameter']);
    expect(group.queryByLabelText('Length')).toBeNull();
    fireEvent.change(group.getByLabelText('Diameter'), { target: { value: ' 3 ' } });
    expect((await save()).parameters).toEqual([{ templateId: DIA, value: '3', unit: 'mm' }]);
  });

  it('saves with all of them empty', async () => {
    const { save } = await open();
    const body = await save();
    expect(body).toMatchObject({ name: 'M3 x 6', variantOfId: 'p1' });
    expect(body).not.toHaveProperty('parameters');
  });

  it('puts a server error under its input when an earlier one was left empty', async () => {
    const { dialog, group, save } = await open({
      'POST /parts': apiError(400, 'invalid_request', { fields: [{ field: 'parameters[0].value', code: 'invalid', message: 'x' }] }),
    });
    fireEvent.change(group.getByLabelText('Diameter'), { target: { value: 'wide' } });
    await save();
    await waitFor(() => expect(group.getByLabelText('Diameter').getAttribute('aria-invalid')).toBe('true'));
    expect(group.getByLabelText('Note').getAttribute('aria-invalid')).toBeNull();
    expect(dialog.getByRole('alert').textContent).not.toContain('parameters[0]');
  });
});

describe('PartPage what variants fill in', () => {
  const [DIA, OUT] = ['dia', 'out'];
  const template = (id: string, name: string) => ({ id, name, type: 'text', unit: null, choices: [], description: '', version: 1, createdAt: at, updatedAt: at });
  const ref = {
    [`GET /categories/${CAT}/parameters`]: { items: [{ templateId: TPL, required: false }, { templateId: DIA, required: false }] },
    'GET /parameter-templates': { items: [template(TPL, 'Length'), template(DIA, 'Diameter'), template(OUT, 'Outside')] },
    'GET /parts/p1/variants': { items: [], nextCursor: null },
  };
  const own = (templateId: string, value: string) => ({
    parameters: [{ templateId, value, unit: null }], effectiveParameters: [{ templateId, value, unit: null, source: 'own', required: false }],
  });
  const section = async () => within(await screen.findByRole('region', { name: 'Parameters' }));
  const itemWith = (name: string) => {
    const region = within(screen.getByRole('region', { name: 'Parameters' }));
    const item = region.getAllByRole('listitem').find((i) => i.textContent?.includes(name));
    if (!item) throw new Error(`no parameter "${name}"`);
    return item;
  };
  const row = async (name: string) => {
    await (await section()).findByText(name);
    return itemWith(name);
  };
  const actions = async (name: string) => {
    const el = await row(name);
    if (!within(el).queryByRole('button', { name: 'More actions' })) return [];
    const items = await openRowMenu(el);
    await closeMenu();
    return items;
  };

  const variant = { ...base, variantOfId: 't1', ...own(DIA, '3'), missingParameters: [{ templateId: OUT }] };
  const templatePart = { ...base, id: 't1', isTemplate: true, variantParameters: [TPL, OUT] };

  it('offers a variant "Set value" only for what its template part lists, and only clearing for another own value', async () => {
    page({ ...ref, 'GET /parts/p1': variant, 'GET /parts/t1': templatePart });
    await waitFor(async () => expect(await actions('Length')).toEqual(['Set value']));
    expect(await actions('Diameter')).toEqual(['Clear value']);
    // Outside the category: a row from `missingParameters`.
    expect((await row('Outside')).textContent).toContain('Missing');
    expect((await row('Length')).textContent).not.toContain('Missing');
    expect(await actions('Outside')).toEqual(['Set value']);
  });

  it('offers a variant no value while its template part is unknown', async () => {
    const { qc } = page({ ...ref, 'GET /parts/p1': variant, 'GET /parts/t1': apiError(503, 'upstream_unavailable') });
    await row('Outside');
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(await actions('Length')).toEqual([]);
    expect(await actions('Diameter')).toEqual(['Clear value']);
  });

  const listing = { ...base, isTemplate: true, variantParameters: [TPL], ...own(DIA, '3') };

  it('marks no source on an own value, and a dash where there is none', async () => {
    page({ ...ref, 'GET /parts/p1': { ...base, ...own(DIA, '3') } });
    await waitFor(async () => expect((await row('Diameter')).textContent).toBe('Diameter3'));
    expect((await row('Length')).textContent).toBe('Length—No value');
  });

  it('says that a value is inherited from the template part', async () => {
    const inherited = { templateId: DIA, value: '3', unit: null, source: 'template', required: false };
    page({ ...ref, 'GET /parts/p1': { ...base, variantOfId: 't1', effectiveParameters: [inherited] }, 'GET /parts/t1': templatePart });
    await waitFor(async () => expect((await row('Diameter')).textContent).toContain('From template part'));
  });

  it('shows a part without a list (the older API)', async () => {
    page({ ...ref, 'GET /parts/p1': { ...listing, variantParameters: undefined } });
    expect((await row('Length')).textContent).not.toContain('Filled in by variants');
    expect(await actions('Diameter')).toContain('Edit');
  });

  it('marks what variants fill in on a template part, and offers to add only what it has no value for', async () => {
    page({ ...ref, 'GET /parts/p1': listing });
    expect((await row('Length')).textContent).toContain('Filled in by variants');
    expect(await actions('Length')).toEqual(['Stop variants filling in']);
    expect(await actions('Diameter')).toEqual(['Edit', 'Clear value', 'Let variants fill in (clear the value first)']);
    fireEvent.click(within(itemWith('Diameter')).getByRole('button', { name: 'More actions' }));
    expect((await screen.findByRole('menuitem', { name: /Let variants fill in/ })).getAttribute('aria-disabled')).toBe('true');
  });

  it('appends to the list and takes out of it, each with the version of the part', async () => {
    let current = { ...base, isTemplate: true, variantParameters: [TPL] };
    const { calls } = page({
      ...ref,
      'GET /parts/p1': () => current,
      'PATCH /parts/p1': (body: unknown) => (current = { ...current, ...(body as object), version: current.version + 1 }),
    });
    await row('Diameter');
    await openRowMenu(itemWith('Diameter'));
    await chooseMenuItem('Let variants fill in');
    await waitFor(() => expect(itemWith('Diameter').textContent).toContain('Filled in by variants'));
    await openRowMenu(itemWith('Length'));
    await chooseMenuItem('Stop variants filling in');
    await waitFor(() => expect(itemWith('Length').textContent).not.toContain('Filled in by variants'));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => [c.body, c.headers['if-match']])).toEqual([
      [{ variantParameters: [TPL, DIA] }, '"7"'],
      [{ variantParameters: [DIA] }, '"8"'],
    ]);
  });

  it('says what stops an entry being taken out', async () => {
    page({
      ...ref,
      'GET /parts/p1': listing,
      'PATCH /parts/p1': apiError(409, 'blocked_by_dependency', { blockers: [{ objectType: 'part', count: 1, sample: [{ label: 'M3 x 6' }] }] }),
    });
    await row('Length');
    await openRowMenu(itemWith('Length'));
    await chooseMenuItem('Stop variants filling in');
    expect((await screen.findByRole('alert')).textContent).toContain('M3 x 6');
  });

  it('locks the list after a conflict until Load latest', async () => {
    page({ ...ref, 'GET /parts/p1': listing, 'PATCH /parts/p1': apiError(412, 'version_conflict') });
    await row('Length');
    await openRowMenu(itemWith('Length'));
    await chooseMenuItem('Stop variants filling in');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This was changed by someone else.');
    await openRowMenu(itemWith('Length'));
    expect(screen.getByRole('menuitem', { name: 'Stop variants filling in' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps the list of a managed template part read-only', async () => {
    page({ ...ref, 'GET /parts/p1': { ...listing, managedBy: { source: 'lib', key: 'm3', path: 'm3.yaml' } } });
    expect((await row('Length')).textContent).toContain('Filled in by variants');
    expect(within(itemWith('Length')).queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('says under the category that the new one lacks a listed parameter', async () => {
    page({
      ...ref,
      'GET /parts/p1': { ...base, isTemplate: true, variantParameters: [TPL] },
      'PATCH /parts/p1': apiError(400, 'invalid_request', { fields: [{ field: 'variantParameters[0]', code: 'invalid', message: 'x' }] }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit part' }));
    fireEvent.change(dialog.getByLabelText(/^Name/), { target: { value: 'New' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(await dialog.findByText(/The variants fill in “Length”/)).toBeTruthy();
    expect(dialog.queryByText(/variantParameters/)).toBeNull();
  });
});

describe('PartPage manufacturer and supplier parts of a template part', () => {
  const routes = { 'GET /parts/p1': { ...base, isTemplate: true }, 'GET /parts/p1/variants': { items: [], nextCursor: null }, 'GET /companies/c1': { id: 'c1', version: 1, name: 'Acme', aliases: [], website: null, description: '', defaultCurrency: null, isSupplier: true, isManufacturer: true } };
  const link = { id: 'l1', version: 1, partId: 'p1', companyId: 'c1', url: null, description: '', status: 'active' };
  const lists = ['/parts/p1/manufacturer-parts', '/parts/p1/supplier-parts'];
  const settled = async (api: ReturnType<typeof page>) => {
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    await waitFor(() => expect(lists.every((path) => api.calls.some((c) => c.path === path))).toBe(true));
    await waitFor(() => expect(api.qc.isFetching()).toBe(0));
  };
  const regions = () => ['Manufacturer parts', 'Supplier parts'].map((name) => screen.queryByRole('region', { name }) !== null);

  it('has no section without any record, only the buttons to add one', async () => {
    await settled(page(routes));
    expect(await screen.findByRole('button', { name: 'Add manufacturer part' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add supplier part' })).toBeTruthy();
    expect(regions()).toEqual([false, false]);
    expect(screen.queryByRole('checkbox', { name: /inactive/i })).toBeNull();
  });

  it('shows a reader nothing of them', async () => {
    await settled(page({ ...routes, 'GET /me': meAnswer() }));
    expect(regions()).toEqual([false, false]);
    expect(screen.queryByRole('button', { name: /^Add (manufacturer|supplier) part$/ })).toBeNull();
  });

  it.each(['active', 'inactive'])('shows the section of a list with a record (%s), each on its own', async (status) => {
    await settled(page({ ...routes, 'GET /parts/p1/supplier-parts': { items: [{ ...link, status, manufacturerPartId: null, sku: 'S-1', packQuantity: '1', packUnit: null }] } }));
    await screen.findByRole('region', { name: 'Supplier parts' });
    expect(regions()).toEqual([false, true]);
  });

  it.each([['a plain part', null], ['a variant', 't1']])('shows both sections of %s, without any record', async (_, variantOfId) => {
    await settled(page({ 'GET /parts/p1': { ...base, variantOfId }, 'GET /parts/t1': { ...base, id: 't1', isTemplate: true } }));
    expect(regions()).toEqual([true, true]);
  });
});

describe('PartPage externally managed records', () => {
  const managedBy = { source: 'my lib', key: 'm3', path: 'parts/M3 screw #1.yaml' };
  const source = { 'GET /external-sources/my%20lib': { name: 'my lib', url: 'https://git.example.org/lib/blob/main', version: 1 } };
  const m = (id: string, over = {}) => ({ id, version: 1, partId: 'p1', companyId: 'c1', mpn: id, url: null, description: '', status: 'active', ...over });
  const s = (id: string, over = {}) => ({ id, version: 1, partId: 'p1', companyId: 'c1', manufacturerPartId: null, sku: id, url: null, packQuantity: '1', packUnit: null, description: '', status: 'active', ...over });
  const company = { 'GET /companies/c1': { id: 'c1', version: 1, name: 'Acme', aliases: [], website: null, description: '', defaultCurrency: null, isSupplier: true, isManufacturer: true } };
  const badges = () => screen.queryAllByText('Managed in git').map((e) => e.closest('[title]')!);

  it('offers no edit, status or parameter change of a managed part, links to its file, and still adds parts of our own', async () => {
    page({ 'GET /parts/p1': { ...withLength(7, '10'), managedBy }, ...source });
    const link = await screen.findByRole('link', { name: 'Managed in git' });
    expect(link.getAttribute('href')).toBe('https://git.example.org/lib/blob/main/parts/M3%20screw%20%231.yaml');
    expect(link.getAttribute('title')).toBe(managedBy.path);
    expect(await screen.findByText('10 mm')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Add manufacturer part' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add supplier part' })).toBeTruthy();
  });

  it('keeps "New variant" on a managed template part', async () => {
    page({ 'GET /parts/p1': { ...base, isTemplate: true, managedBy }, 'GET /parts': { items: [], nextCursor: null }, ...source });
    expect(await screen.findByRole('button', { name: 'New variant' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('judges each manufacturer and supplier part on its own', async () => {
    page({
      'GET /parts/p1': { ...base, managedBy: null }, ...company, ...source,
      'GET /parts/p1/manufacturer-parts': { items: [m('MPN-GIT', { managedBy }), m('MPN-OWN', { managedBy: null })] },
      'GET /parts/p1/supplier-parts': { items: [s('SKU-GIT', { managedBy }), s('SKU-OWN')] },
    });
    await screen.findByText('SKU-OWN');
    await screen.findByText('MPN-OWN');
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Managed in git' })).toHaveLength(2));
    expect(rowWith('MPN-GIT').textContent).toContain('Managed in git');
    expect(rowWith('MPN-OWN').textContent).not.toContain('Managed in git');
    // A managed supplier part has no action at all, so no menu button either.
    expect(within(rowWith('SKU-GIT')).queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(await openRowMenu(rowWith('SKU-OWN'))).toEqual(['Edit', 'Deactivate']);
    expect(await openRowMenu(rowWith('MPN-OWN'))).toEqual(['Edit', 'Add supplier part from this', 'Deactivate']);
    expect(await openRowMenu(rowWith('MPN-GIT'))).toEqual(['Add supplier part from this']);
    await chooseMenuItem('Add supplier part from this');
    expect(await screen.findByRole('dialog', { name: /supplier part/i })).toBeTruthy();
  });

  it('has no row menu for an inactive managed manufacturer part', async () => {
    page({ 'GET /parts/p1': base, ...company, ...source, 'GET /parts/p1/manufacturer-parts': { items: [m('MPN-GIT', { managedBy, status: 'inactive' })] } });
    fireEvent.click(within(await screen.findByRole('region', { name: 'Manufacturer parts' })).getByRole('checkbox'));
    await screen.findByText('MPN-GIT');
    expect(within(rowWith('MPN-GIT')).queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it.each([
    ['has no URL', { 'GET /external-sources/my%20lib': { name: 'my lib', url: null, version: 1 } }],
    ['is not found', {}],
    ['fails', { 'GET /external-sources/my%20lib': apiError(503, 'upstream_unavailable') }],
  ])('shows the plain mark, with no error, when the source %s', async (_, routes) => {
    const { calls, qc } = page({ 'GET /parts/p1': { ...base, managedBy }, ...routes });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    await waitFor(() => expect(calls.some((c) => c.path === '/external-sources/my%20lib')).toBe(true));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(badges().map((b) => b.getAttribute('title'))).toEqual([managedBy.path]);
    expect(screen.queryByRole('link', { name: 'Managed in git' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([['null', null], ['missing (the older API)', undefined]])('treats a part with managedBy %s as ours and asks for no source', async (_, value) => {
    const { calls } = page({
      'GET /parts/p1': { ...base, managedBy: value }, ...company,
      'GET /parts/p1/supplier-parts': { items: [s('SKU-1', { managedBy: value })] },
    });
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    await screen.findByText('SKU-1');
    expect(await openRowMenu(rowWith('SKU-1'))).toEqual(['Edit', 'Deactivate']);
    expect(badges()).toEqual([]);
    expect(calls.some((c) => c.path.startsWith('/external-sources'))).toBe(false);
  });
});
