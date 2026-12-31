import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { apiError, meAnswer, noAccessAnswer, renderWithApi } from '../test/fakeApi';
import { CompanyPage } from './CompanyPage';

// The no-access page offers to sign out.
vi.mock('../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(() => i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const company = (over = {}) => ({
  id: 'c1', version: 3, name: 'Acme', aliases: ['ACME Inc'], website: 'https://acme.example.org', description: 'Fasteners', defaultCurrency: 'USD',
  isSupplier: true, isManufacturer: false, createdAt: at, updatedAt: at, ...over,
});
const part = (id: string, name: string) => ({ id, name, version: 1, status: 'active' });

function page(routes: Record<string, unknown>, me = meAnswer({ isMaintainer: true })) {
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
  it('shows the company, with no edit button for a plain user', async () => {
    page({ 'GET /companies/c1': company() }, meAnswer());
    expect(await screen.findByRole('heading', { name: 'Acme', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('hides the part sections and the edit button when /me says allowed: false', async () => {
    const { qc } = page({ 'GET /companies/c1': company() }, noAccessAnswer());
    expect(await screen.findByRole('heading', { name: 'Acme', level: 1 })).toBeTruthy();
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByRole('heading', { name: 'Manufacturer parts' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('offers no edit of a managed company and links to its file', async () => {
    page({
      'GET /companies/c1': company({ managedBy: { source: 'lib', key: 'acme', path: 'companies/Acme & Co?.yaml' } }),
      'GET /external-sources/lib': { name: 'lib', url: 'https://git.example.org/lib/blob/main', version: 1 },
    });
    const link = await screen.findByRole('link', { name: 'Managed in git' });
    expect(link.getAttribute('href')).toBe('https://git.example.org/lib/blob/main/companies/Acme%20%26%20Co%3F.yaml');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('shows the plain mark when the source has no URL', async () => {
    const { calls, qc } = page({
      'GET /companies/c1': company({ managedBy: { source: 'lib', key: 'acme', path: 'companies/acme.yaml' } }),
      'GET /external-sources/lib': { name: 'lib', url: null, version: 1 },
    });
    expect(await screen.findByTitle('companies/acme.yaml')).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === '/external-sources/lib')).toBe(true));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByRole('link', { name: 'Managed in git' })).toBeNull();
  });

  it.each([['null', null], ['missing (the older API)', undefined]])('treats a company with managedBy %s as ours', async (_, managedBy) => {
    const { calls } = page({ 'GET /companies/c1': company({ managedBy }) });
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.queryByText('Managed in git')).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/external-sources'))).toBe(false);
  });

  it('looks the names up without `part` (the older API), each distinct part once', async () => {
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

  it('takes the part names from the lists, with no request per part', async () => {
    const link = (id: string, partId: string, name: string) => ({ id, version: 1, partId, companyId: 'c1', url: null, description: '', status: 'active', part: { id: partId, name, status: 'inactive' } });
    const { calls, qc } = page({
      'GET /companies/c1': company(),
      'GET /manufacturer-parts': { items: [{ ...link('m1', 'p1', 'M3 screw'), mpn: 'X-1' }], nextCursor: null },
      'GET /supplier-parts': { items: [{ ...link('s1', 'p2', 'M4 screw'), manufacturerPartId: null, sku: 'S-1', packQuantity: '1', packUnit: null }], nextCursor: null },
    });
    expect((await screen.findByRole('link', { name: 'M3 screw' })).getAttribute('href')).toBe('/parts/p1');
    expect((await screen.findByRole('link', { name: 'M4 screw' })).getAttribute('href')).toBe('/parts/p2');
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(calls.filter((c) => c.path === '/manufacturer-parts' || c.path === '/supplier-parts').map((c) => c.query.get('include'))).toEqual(['part', 'part']);
    expect(calls.some((c) => c.path.startsWith('/parts'))).toBe(false);
    expect(screen.queryByText('Inactive')).toBeNull(); // the badge is the link's status, not the part's
  });

  it('offers the description of a part that has one, to a user who may not write', async () => {
    const link = { version: 1, partId: 'p1', companyId: 'c1', url: null, status: 'active', part: { id: 'p1', name: 'M3 screw', status: 'active' } };
    const supplier = { ...link, manufacturerPartId: null, packQuantity: '1', packUnit: null };
    page({
      'GET /companies/c1': company(),
      'GET /manufacturer-parts': { items: [{ ...link, id: 'm1', mpn: 'X-1', description: 'Old stock' }], nextCursor: null },
      'GET /supplier-parts': { items: [{ ...supplier, id: 's1', sku: 'S-1', description: 'Bulk box' }, { ...supplier, id: 's2', sku: 'S-2', description: '' }], nextCursor: null },
    }, meAnswer());
    expect(await screen.findByRole('button', { name: 'Description: X-1' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Description: S-1' }));
    expect((await screen.findByRole('dialog', { name: 'Description: S-1' })).textContent).toBe('Bulk box');
    expect(screen.queryByRole('button', { name: 'Description: S-2' })).toBeNull();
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

  /** The edit dialog open with a typed name; `refetch` then asks for everything again, the company answering `next`. */
  async function typing() {
    let answer: unknown = company();
    const { qc } = page({ 'GET /companies/c1': () => answer });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const name = (await screen.findByLabelText(/^Name/)) as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Mine' } });
    const refetch = (next: unknown) => act(async () => { answer = next; await qc.invalidateQueries(); });
    return { name, refetch };
  }

  it('keeps the page and the open form when a refetch of the company fails', async () => {
    const { name, refetch } = await typing();
    await refetch(apiError(500, 'internal_error'));
    expect(await screen.findByRole('alert', { hidden: true })).toBeTruthy();
    expect(name.isConnected).toBe(true);
    expect(name.value).toBe('Mine');
  });

  it('replaces the page when a refetch says the company is gone', async () => {
    const { name, refetch } = await typing();
    await refetch(apiError(404, 'not_found'));
    expect(await screen.findByRole('heading', { name: 'Page not found', hidden: true })).toBeTruthy();
    expect(name.isConnected).toBe(false);
  });

  it('replaces the page when a refetch says the user lost access', async () => {
    const { name, refetch } = await typing();
    await refetch(apiError(403, 'missing_role'));
    expect(await screen.findByText('No access to the part catalog')).toBeTruthy();
    expect(name.isConnected).toBe(false);
  });
});
