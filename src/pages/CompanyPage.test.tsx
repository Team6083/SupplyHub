import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, renderWithApi } from '../test/fakeApi';
import { CompanyPage } from './CompanyPage';

beforeAll(() => i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const company = (over = {}) => ({
  id: 'c1', version: 3, name: 'Acme', aliases: ['ACME Inc'], website: 'https://acme.example.org', description: 'Fasteners', defaultCurrency: 'USD',
  isSupplier: true, isManufacturer: false, createdAt: at, updatedAt: at, ...over,
});
const part = (id: string, name: string) => ({ id, name, version: 1, status: 'active' });

function page(routes: Record<string, unknown>, me = { sub: 's', name: 'Mia', isMaintainer: true, isAdmin: false }) {
  return renderWithApi(
    <MemoryRouter initialEntries={['/companies/c1']}>
      <Routes><Route path="/companies/:id" element={<CompanyPage />} /></Routes>
    </MemoryRouter>,
    { 'GET /me': me, 'GET /manufacturer-parts': { items: [], nextCursor: null }, 'GET /supplier-parts': { items: [], nextCursor: null }, ...routes },
  );
}

/** The combobox only takes typing once it has focus. */
function typeCurrency(input: HTMLElement, text: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
}

describe('CompanyPage', () => {
  it('shows the company with the purchasing sync note, and no edit button for a plain user', async () => {
    page({ 'GET /companies/c1': company() }, { sub: 's', name: 'P', isMaintainer: false, isAdmin: false });
    expect(await screen.findByRole('heading', { name: 'Acme', level: 1 })).toBeTruthy();
    expect(screen.getByText(/Purchasing copies supplier companies/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('lists its parts with the part name linked, fetching each distinct part once', async () => {
    const { calls } = page({
      'GET /companies/c1': company(),
      'GET /manufacturer-parts': { items: [{ id: 'm1', version: 1, partId: 'p1', companyId: 'c1', mpn: 'X-1', url: null, description: '', status: 'active' }], nextCursor: null },
      'GET /supplier-parts': {
        items: [
          { id: 's1', version: 1, partId: 'p1', companyId: 'c1', manufacturerPartId: null, sku: 'S-1', url: null, packQuantity: '1', packUnit: null, description: '', status: 'active' },
          { id: 's2', version: 1, partId: 'p2', companyId: 'c1', manufacturerPartId: null, sku: 'S-2', url: null, packQuantity: '10', packUnit: null, description: '', status: 'active' },
        ],
        nextCursor: null,
      },
      'GET /parts/p1': part('p1', 'M3 screw'),
      'GET /parts/p2': part('p2', 'M4 screw'),
    });
    const links = await screen.findAllByRole('link', { name: 'M3 screw' });
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0]!.getAttribute('href')).toBe('/parts/p1');
    expect(await screen.findByRole('link', { name: 'M4 screw' })).toBeTruthy();
    expect(calls.filter((c) => c.path === '/parts/p1')).toHaveLength(1);
  });

  it('pages the company\'s manufacturer parts by cursor, Previous going back', async () => {
    const m = (id: string, partId: string) => ({ id, version: 1, partId, companyId: 'c1', mpn: id, url: null, description: '', status: 'active' });
    page({
      'GET /companies/c1': company(),
      'GET /manufacturer-parts': (_b: unknown, url: URL) => (url.searchParams.get('cursor') ? { items: [m('MPN-B', 'p2')], nextCursor: null } : { items: [m('MPN-A', 'p1')], nextCursor: 'n1' }),
      'GET /parts/p1': part('p1', 'M3 screw'),
      'GET /parts/p2': part('p2', 'M4 screw'),
    });
    expect(await screen.findByText('MPN-A')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('MPN-B')).toBeTruthy();
    expect(screen.queryByText('MPN-A')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(await screen.findByText('MPN-A')).toBeTruthy();
  });

  it('keeps the typed input on a version conflict, and Load latest replaces it; nothing is resent', async () => {
    let current = company();
    const { calls } = page({
      'GET /companies/c1': () => current,
      'PATCH /companies/c1': () => apiError(412, 'version_conflict', { version: 4 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const name = (await screen.findByLabelText(/^Name/)) as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Acme Corp' } });
    current = company({ version: 4, name: 'Acme Ltd' }); // someone else saved meanwhile
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('This was changed by someone else.')).toBeTruthy();
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Acme Corp');
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    expect(calls.find((c) => c.method === 'PATCH')!.headers['if-match']).toBe('"3"');
    // Save stays off until Load latest, even though the background refetch already brought version 4.
    await waitFor(() => expect(calls.filter((c) => c.path === '/companies/c1').length).toBeGreaterThan(2));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);

    fireEvent.click(within(alert).getByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Acme Ltd'));
    expect(screen.queryByText('This was changed by someone else.')).toBeNull();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });

  it('sends only the changed fields with the current version, and shows the saved company', async () => {
    let current = company();
    const { calls } = page({
      'GET /companies/c1': () => current,
      'PATCH /companies/c1': (body: unknown) => (current = company({ ...(body as object), version: 4 })),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    typeCurrency(await screen.findByRole('combobox', { name: /^Default currency/ }), 'twd');
    await waitFor(() => expect((screen.getByRole('combobox', { name: /^Default currency/ }) as HTMLInputElement).value).toBe('TWD'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body).toEqual({ defaultCurrency: 'TWD' });
    expect(patch.headers['if-match']).toBe('"3"');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
    expect(screen.getByText('TWD')).toBeTruthy();
  });

  it('refuses a currency that is not three capital letters without calling the API', async () => {
    const { calls } = page({ 'GET /companies/c1': company() });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    typeCurrency(await screen.findByRole('combobox', { name: /^Default currency/ }), 'US');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/three capital letters/i)).toBeTruthy();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
});
