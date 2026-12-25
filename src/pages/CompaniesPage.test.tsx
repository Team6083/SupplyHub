import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { meAnswer, renderWithApi } from '../test/fakeApi';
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
  it('makes the address itself the link to the outside page, and leaves an unsafe one as text', async () => {
    page('/companies', () => ({ items: [{ ...company('a', 'Alpha'), website: 'https://alpha.example.org' }, { ...company('b', 'Beta'), website: 'javascript:alert(1)' }], nextCursor: null }));
    const link = await screen.findByRole('link', { name: /Open Alpha website/ });
    expect(link.textContent).toBe('https://alpha.example.org');
    expect(link.getAttribute('href')).toContain('https://alpha.example.org');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(rowWith('Beta').textContent).toContain('javascript:alert(1)');
    expect(screen.queryByRole('link', { name: /Open Beta website/ })).toBeNull();
  });
});
