import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { apiError, renderWithApi } from '../test/fakeApi';
import { PartPage } from './PartPage';

vi.mock('../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(() => i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const CAT = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const TPL = 'cccccccccccccccccccccccc';
const base = {
  id: 'p1', version: 7, name: 'M3 screw', description: '', categoryId: CAT, unit: null, trackingMode: 'quantity', isTemplate: false, variantOfId: null,
  isVirtual: false, isPurchaseable: true, isAssembly: false, status: 'active', parameters: [], effectiveParameters: [], missingParameters: [], createdAt: at, updatedAt: at,
};
const withLength = (version: number, value: string) => ({
  ...base, version, parameters: [{ templateId: TPL, value, unit: 'mm' }], effectiveParameters: [{ templateId: TPL, value, unit: 'mm', source: 'own', required: false }],
});

const reference = {
  'GET /me': { sub: 's', name: 'Mia', isMaintainer: true, isAdmin: false },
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
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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

  it('shows an error with a retry in the sections when /me fails otherwise, while the part still shows', async () => {
    page({ 'GET /parts/p1': base, 'GET /me': apiError(503, 'upstream_unavailable') });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows no write actions to a plain user', async () => {
    page({ 'GET /parts/p1': base, 'GET /me': { sub: 's', name: 'P', isMaintainer: false, isAdmin: false } });
    await screen.findByRole('heading', { name: 'M3 screw', level: 1 });
    for (const name of ['Edit', 'Deactivate', 'Add manufacturer part', 'Add supplier part']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('shows "not found" for an unknown part', async () => {
    page({ 'GET /parts/p1': apiError(404, 'not_found') });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});
