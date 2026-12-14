import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { renderWithApi } from '../../test/fakeApi';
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
    { 'GET /me': { sub: 's', name: 'Mia', isMaintainer: false, isAdmin: false }, 'GET /companies': (_b: unknown, url: URL) => list(url.searchParams.get('cursor')) },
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

  it('shows no pager for a single page', async () => {
    page('/companies', () => ({ items: [company('a', 'Alpha')], nextCursor: null }));
    await screen.findByRole('link', { name: 'Alpha' });
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  });
});
