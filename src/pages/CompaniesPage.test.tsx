import { toaster } from '@team6083/ui';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { apiError, me, meAnswer, renderWithApi, renderWithHub, type Routes as ApiRoutes } from '../test/fakeApi';
import { rowWith } from '../test/dataTable';
import { CompaniesPage } from './CompaniesPage';

beforeAll(() => i18n.changeLanguage('en'));

const company = (id: string, name: string) => ({ id, name, version: 1, aliases: [], website: null, description: '', defaultCurrency: null, isSupplier: true, isManufacturer: false });
const where = () => screen.getByTestId('where').textContent;

function page(initial: string, list: (cursor: string | null) => unknown) {
  return renderWithApi(
    <MemoryRouter initialEntries={[initial]}>
      <Where />
      <Routes><Route path="/companies" element={<CompaniesPage />} /></Routes>
    </MemoryRouter>,
    { 'GET /me': meAnswer(), 'GET /companies': (_b: unknown, url: URL) => list(url.searchParams.get('cursor')) },
  );
}
function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

describe('CompaniesPage paging', () => {
  it('shows one page at a time with the page in the URL, and a filter change starts over', async () => {
    const { calls } = page('/companies', (cursor) =>
      cursor === 'c1' ? { items: [company('b', 'Beta')], nextCursor: null } : { items: [company('a', 'Alpha')], nextCursor: 'c1' });
    expect(await screen.findByRole('link', { name: 'Alpha' })).toBeTruthy();
    expect(calls.find((c) => c.path === '/companies')!.query.get('limit')).toBe('25');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByRole('link', { name: 'Beta' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Alpha' })).toBeNull();
    expect(where()).toBe('/companies?cursor=c1');
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(await screen.findByRole('link', { name: 'Alpha' })).toBeTruthy();
    expect(where()).toBe('/companies');
  });

  it('takes no search text longer than the API accepts', async () => {
    page('/companies', () => ({ items: [], nextCursor: null }));
    const box = (await screen.findByRole('textbox')) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'x'.repeat(201) } });
    expect(box.value).toHaveLength(200);
  });

  it('shows no pager for a single page', async () => {
    page('/companies', () => ({ items: [company('a', 'Alpha')], nextCursor: null }));
    await screen.findByRole('link', { name: 'Alpha' });
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  });
});

describe('CompaniesPage externally managed companies', () => {
  it('marks them by name without asking for the source', async () => {
    const managed = { ...company('a', 'Alpha'), managedBy: { source: 'lib', key: 'alpha', path: 'companies/alpha.yaml' } };
    const { calls } = page('/companies', () => ({ items: [managed, { ...company('b', 'Beta'), managedBy: null }, company('c', 'Gamma')], nextCursor: null }));
    const badge = await screen.findByTitle('companies/alpha.yaml');
    expect(badge.textContent).toBe('Managed in git');
    expect(rowWith('Alpha').contains(badge)).toBe(true);
    expect(screen.getAllByText('Managed in git')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Managed in git' })).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/external-sources'))).toBe(false);
  });
});

describe('CompaniesPage websites', () => {
  it('shows the site as the link to the outside page, and leaves an unsafe one as text', async () => {
    page('/companies', () => ({ items: [{ ...company('a', 'Alpha'), website: 'https://alpha.example.org' }, { ...company('b', 'Beta'), website: 'javascript:alert(1)' }], nextCursor: null }));
    const link = await screen.findByRole('link', { name: /Open Alpha website/ });
    expect(link.textContent).toBe('alpha.example.org');
    expect(link.getAttribute('href')).toContain('https://alpha.example.org');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(rowWith('Beta').textContent).toContain('javascript:alert(1)');
    expect(screen.queryByRole('link', { name: /Open Beta website/ })).toBeNull();
  });
});

describe('CompaniesPage vendors without a company', () => {
  const vendor = (id: string, name: string, over = {}) => ({
    id, version: 1, name, aliases: [], defaultCurrency: 'USD', website: '', notes: '', active: true, partbookCompanyId: null, ...over,
  });
  const vendors = { items: [vendor('v1', 'Loose', { active: false, website: 'https://loose.example.org' }), vendor('v2', 'Linked', { partbookCompanyId: 'a' })] };
  const hub = (roles: Parameters<typeof me>[0], extra: ApiRoutes = {}) => renderWithHub(
    <MemoryRouter initialEntries={['/companies']}><CompaniesPage /></MemoryRouter>,
    {
      'partbook GET /me': meAnswer(), 'procurementHub GET /me': me(roles), 'GET /companies': { items: [company('a', 'Alpha')], nextCursor: null },
      'GET /meta': { build: {}, baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], partbookEnabled: false }, 'GET /vendors': vendors, ...extra,
    },
  );
  const title = () => screen.queryByRole('heading', { name: 'Vendors not in the company list' });

  it('lists them, inactive ones marked, for vendor editors, who can edit them', async () => {
    const { calls } = hub({ isPurchaser: true });
    expect(await screen.findByRole('heading', { name: 'Vendors not in the company list' })).toBeTruthy();
    const row = rowWith('Loose');
    expect(row.textContent).toContain('Inactive');
    expect(row.textContent).toContain('loose.example.org');
    expect(screen.queryByText('Linked')).toBeNull();
    expect(calls.find((c) => c.path === '/vendors')!.query.get('includeInactive')).toBe('true');
    expect(calls.some((c) => c.path === '/partbook/name-conflicts')).toBe(false);
  });

  it('shows the companies whose name a vendor uses', async () => {
    hub({ isSystemAdmin: true }, {
      'GET /meta': { build: {}, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], partbookEnabled: true },
      'GET /partbook/name-conflicts': { items: [{ id: 'a', name: 'Alpha', website: '', vendorId: 'v1', vendorName: 'Loose' }] },
    });
    expect(await screen.findByRole('button', { name: 'Review' })).toBeTruthy();
  });

  it('is hidden when there are none', async () => {
    const { qc } = hub({ isPurchaser: true }, { 'GET /vendors': { items: [vendors.items[1]] } });
    await screen.findByRole('link', { name: 'Alpha' });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(title()).toBeNull();
  });

  it('asks for nothing for other users', async () => {
    const { qc, calls } = hub({});
    await screen.findByRole('link', { name: 'Alpha' });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(title()).toBeNull();
    expect(calls.some((c) => c.path === '/vendors')).toBe(false);
  });

  it('leaves the companies listed when purchasing fails', async () => {
    hub({ isPurchaser: true }, { 'GET /vendors': apiError(503, 'unavailable') });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeTruthy();
  });
});

describe('CompaniesPage adding a vendor to the company list', () => {
  const loose = {
    id: 'v1', version: 1, name: 'Loose', aliases: ['LS'], defaultCurrency: 'TWD', website: 'https://loose.example.org', notes: 'Ask for Kim',
    active: true, partbookCompanyId: null,
  };
  const meta = { build: {}, baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], partbookEnabled: true };
  const created = { ...company('c9', 'Loose'), aliases: ['LS'] };
  const linked = { ...loose, partbookCompanyId: 'c9', version: 2 };
  const linkBody = { name: 'Loose', aliases: ['LS'], defaultCurrency: 'TWD', website: 'https://loose.example.org', notes: 'Ask for Kim', active: true, partbookCompanyId: 'c9' };

  const hub = (extra: ApiRoutes = {}) => {
    let done = false;
    return renderWithHub(
      <MemoryRouter initialEntries={['/companies']}><CompaniesPage /></MemoryRouter>,
      {
        'partbook GET /me': meAnswer({ isMaintainer: true }), 'procurementHub GET /me': me({ isPurchaser: true }),
        'GET /companies': { items: [], nextCursor: null }, 'GET /meta': meta, 'GET /partbook/name-conflicts': { items: [] },
        'GET /vendors': () => ({ items: done ? [] : [loose] }),
        'POST /companies': created,
        'PUT /vendors/v1': () => { done = true; return linked; },
        ...extra,
      },
    );
  };
  const addButtons = () => screen.queryAllByRole('button', { name: 'Add to company list' });
  const open = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add to company list' }));
    return within(await screen.findByRole('dialog'));
  };
  const save = async () => {
    const dialog = await open();
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    return dialog;
  };
  const sent = (calls: { method: string; path: string; body: unknown }[], method: string) => calls.filter((c) => c.method === method).map((c) => c.body);
  // A closed dialog can stay mounted in jsdom while it animates out.
  const closed = () => waitFor(() => expect(screen.queryByRole('dialog')?.getAttribute('data-state') ?? 'closed').toBe('closed'));

  it.each([
    ['without the right to write the catalog', { 'partbook GET /me': meAnswer() }],
    ['when purchasing is not connected to the companies', { 'GET /meta': { ...meta, partbookEnabled: false } }],
    ['when the name clashes cannot be read', { 'GET /partbook/name-conflicts': apiError(503, 'unavailable') }],
  ])('is not offered %s', async (_when, extra) => {
    const { qc } = hub(extra);
    await screen.findByRole('heading', { name: 'Vendors not in the company list' });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(addButtons()).toHaveLength(0);
  });

  it('is not offered for a vendor whose name a company already has', async () => {
    const { calls } = hub({
      'GET /vendors': { items: [loose, { ...loose, id: 'v2', name: 'Other', aliases: [] }] },
      'GET /partbook/name-conflicts': { items: [{ id: 'a', name: 'Loose', website: '', vendorId: 'v1', vendorName: 'Loose' }] },
    });
    await screen.findByRole('button', { name: 'Add to company list' });
    expect(addButtons()).toHaveLength(1);
    expect(within(rowWith('Other')).getByRole('button', { name: 'Add to company list' })).toBeTruthy();
    expect(calls.filter((c) => c.path === '/partbook/name-conflicts')).toHaveLength(1);
  });

  it('creates the company from the vendor, then links the vendor to it', async () => {
    const success = vi.spyOn(toaster, 'success');
    const { calls } = hub();
    const dialog = await open();
    const value = (name: RegExp | string) => (dialog.getByLabelText(name) as HTMLInputElement).value;
    expect([value(/^Name/), value('Aliases'), value('Website'), value('Default currency'), value('Description')])
      .toEqual(['Loose', 'LS', 'https://loose.example.org', 'TWD', 'Ask for Kim']);
    const supplier = dialog.getByRole('checkbox', { name: 'Supplier' }) as HTMLInputElement;
    expect([supplier.checked, supplier.disabled]).toEqual([true, true]);
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await closed();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Vendors not in the company list' })).toBeNull());
    expect(sent(calls, 'POST')).toEqual([{
      name: 'Loose', aliases: ['LS'], website: 'https://loose.example.org', description: 'Ask for Kim', defaultCurrency: 'TWD', isSupplier: true, isManufacturer: false,
    }]);
    expect(sent(calls, 'PUT')).toEqual([linkBody]);
    expect(calls.find((c) => c.method === 'PUT')!.headers['if-match']).toBe('"1"');
    expect(success.mock.calls).toEqual([[{ title: 'Vendor linked.' }]]);
    success.mockRestore();
  });

  it('retries only the link when linking fails', async () => {
    let tries = 0;
    const { calls } = hub({ 'PUT /vendors/v1': () => (++tries === 1 ? apiError(409, 'partbook_company_linked') : linked) });
    const dialog = await save();
    expect(await dialog.findByText('Another vendor is already linked to that company.')).toBeTruthy();
    expect(dialog.getByText('Loose was added to the company list, but the vendor is not linked to it yet.')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Link again' }));
    await closed();
    expect(sent(calls, 'POST')).toHaveLength(1);
    expect(sent(calls, 'PUT')).toEqual([linkBody, linkBody]);
  });

  it('asks for the latest vendor after a version conflict before linking again', async () => {
    let changed = false;
    const { calls } = hub({
      'GET /vendors': () => ({ items: [changed ? { ...loose, notes: 'New', version: 2 } : loose] }),
      'PUT /vendors/v1': () => {
        if (changed) return { ...linked, version: 3 };
        changed = true;
        return apiError(412, 'version_conflict');
      },
    });
    const dialog = await save();
    const again = () => dialog.getByRole('button', { name: 'Link again' }) as HTMLButtonElement;
    fireEvent.click(await dialog.findByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(again().disabled).toBe(false));
    fireEvent.click(again());
    await closed();
    expect(sent(calls, 'POST')).toHaveLength(1);
    expect(sent(calls, 'PUT').at(-1)).toEqual({ ...linkBody, notes: 'New' });
    expect(calls.filter((c) => c.method === 'PUT').at(-1)!.headers['if-match']).toBe('"2"');
  });
});
