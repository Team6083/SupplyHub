import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { apiError, renderWithApi } from '../../test/fakeApi';
import { PartPage } from './PartPage';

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
    fireEvent.click(await screen.findByRole('button', { name: /Actions|rowActions|More/i }).catch(() => screen.getAllByRole('button', { name: /row actions|actions/i })[0]!));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));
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
    fireEvent.click(within(alert).getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('M3 cheese screw'));
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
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
