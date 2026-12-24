import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { CompanyPage } from '../../pages/CompanyPage';
import { meAnswer, renderWithApi } from '../../test/fakeApi';
import { COMPANY_FILE } from './companyFile.fixture';

vi.mock('../../auth/AuthGate', () => ({ useSession: () => ({ logout: () => undefined }) }));

beforeAll(async () => {
  await i18n.changeLanguage('en');
  await import('./SuggestCompanyForm');
});

const at = '2026-01-01T00:00:00Z';
const company = {
  id: 'c1', version: 2, name: 'Acme Works', website: 'https://acme.example.com', description: '', isManufacturer: true, isSupplier: true,
  aliases: ['Acme', 'Acme Components', 'acme.example.com'], defaultCurrency: 'USD', createdAt: at, updatedAt: at,
  managedBy: { source: 'sample', key: 'acme', path: 'companies/acme.yaml' },
};
const routes = {
  'GET /me': meAnswer({ isMaintainer: true }),
  'GET /companies/c1': company,
  'GET /external-sources/sample': { name: 'sample', url: 'https://github.com/example-org/parts/blob/main', version: 1 },
  'GET /manufacturer-parts': { items: [], nextCursor: null },
  'GET /supplier-parts': { items: [], nextCursor: null },
};

const sourceFetch = vi.fn<typeof fetch>();
const writeText = vi.fn<(text: string) => Promise<void>>();
const answer = (content: string) => () => Promise.resolve(new Response(content));

beforeEach(() => {
  sourceFetch.mockReset().mockImplementation(answer(COMPANY_FILE));
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', sourceFetch);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

const page = (over: Record<string, unknown> = {}) => renderWithApi(
  <MemoryRouter initialEntries={['/companies/c1']}>
    <Routes><Route path="/companies/:id" element={<CompanyPage />} /></Routes>
  </MemoryRouter>,
  { ...routes, ...over },
);

async function open() {
  fireEvent.click(await screen.findByRole('button', { name: 'Suggest a change' }));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByLabelText(/^Name/);
  return dialog;
}
const review = (dialog: ReturnType<typeof within>) => fireEvent.click(dialog.getByRole('button', { name: 'Review change' }));
const value = (dialog: ReturnType<typeof within>, label: RegExp | string) => (dialog.getByLabelText(label) as HTMLInputElement).value;
async function written(dialog: ReturnType<typeof within>) {
  fireEvent.click(await dialog.findByRole('button', { name: '1. Copy new content' }));
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  return writeText.mock.lastCall![0];
}

describe('Suggest a change to a company', () => {
  it('is offered in place of Edit, only to those who may write', async () => {
    const { qc } = page({ 'GET /me': meAnswer() });
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByRole('button', { name: 'Suggest a change' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('fills the form from the file, and has nothing to take away without a change', async () => {
    sourceFetch.mockImplementation(answer(COMPANY_FILE.replace('name: Acme Works', 'name: Newer name')));
    page();
    const dialog = await open();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(value(dialog, /^Name/)).toBe('Newer name');
    expect(value(dialog, 'Aliases')).toBe('Acme\nAcme Components\nacme.example.com');
    expect(value(dialog, 'Website')).toBe('https://acme.example.com');
    expect(dialog.getByText(/not live yet/)).toBeTruthy();
    review(dialog);
    expect(await dialog.findByText(/Nothing was changed/)).toBeTruthy();
    expect(sourceFetch).toHaveBeenCalledWith('https://raw.githubusercontent.com/example-org/parts/main/companies/acme.yaml', expect.anything());
  });

  it('validates like the normal form, and writes only what changed, nothing to the API', async () => {
    const { calls } = page();
    const dialog = await open();
    expect(dialog.queryByText(/not live yet/)).toBeNull();
    fireEvent.change(dialog.getByLabelText('Website'), { target: { value: 'not a url' } });
    review(dialog);
    expect(await dialog.findByText(/web address|URL|http/i, { selector: '[data-part="error-text"]' })).toBeTruthy();
    fireEvent.change(dialog.getByLabelText('Website'), { target: { value: 'https://acme.example.org' } });
    fireEvent.change(dialog.getByLabelText('Aliases'), { target: { value: 'Acme\nAcme Parts\nacme.example.com' } });
    review(dialog);
    expect(await written(dialog)).toBe(COMPANY_FILE.replace('website:   https://acme.example.com', 'website:   https://acme.example.org').replace('Acme Components', 'Acme Parts'));
    expect(dialog.getByText("git apply -- 'acme.patch'")).toBeTruthy();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('refuses the file of another record', async () => {
    sourceFetch.mockImplementation(answer(COMPANY_FILE.replace('key: acme', 'key: other')));
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest a change' }));
    expect((await within(await screen.findByRole('dialog')).findByRole('alert')).textContent).toContain('belongs to another record');
  });
});
