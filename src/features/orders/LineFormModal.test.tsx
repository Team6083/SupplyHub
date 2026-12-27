import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { VendorOrder } from '../../api/procurementHub/types';
import { meAnswer, renderWithHub, type Routes } from '../../test/fakeApi';
import { LineFormModal } from './LineFormModal';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

const order = { id: 'vo1', vendorId: 'v1', currency: 'TWD', status: 'draft', version: 3, lines: [] } as unknown as VendorOrder;
const supplierPart = (id: string, sku: string, name: string, status = 'active') => ({
  id, partId: `p-${id}`, companyId: 'c1', sku, url: `https://acme.example/${sku}`, gtin: null, packQuantity: '1', packUnit: null, status: 'active',
  part: { id: `p-${id}`, name, status },
});
const price = (currency: string) => ({ name: '', vendorId: null, vendorName: '', sku: '', unitPrice: { amount: '8', currency }, url: '', inStock: null });

function show(routes: Routes = {}, companyId: string | null = 'c1') {
  return renderWithHub(<LineFormModal order={order} teams={[]} line={null} open onClose={() => undefined} />, {
    'GET /meta': { baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], lookupEnabled: true },
    'GET /vendors': { items: [{ id: 'v1', name: 'Acme', active: true, defaultCurrency: 'TWD', partbookCompanyId: companyId }] },
    'partbook GET /me': meAnswer(),
    'partbook GET /supplier-parts': { items: [supplierPart('s1', 'A-100', 'M3 screw'), supplierPart('s2', 'A-200', 'M4 screw'), supplierPart('s3', 'A-300', 'Old screw', 'inactive')], nextCursor: null },
    'GET /lookup': price('TWD'),
    ...routes,
  });
}
const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const search = async (text: string) => fireEvent.change(await screen.findByLabelText(/^Find a part/), { target: { value: text } });
const choose = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }));

describe('LineFormModal parts catalog', () => {
  it("offers the vendor's parts and fills name, SKU and the price in the order's currency", async () => {
    const { calls } = show();
    await search('screw');
    await screen.findByRole('button', { name: /M3 screw/ });
    expect(screen.queryByRole('button', { name: /Old screw/ })).toBeNull();
    expect(calls.find((c) => c.path === '/supplier-parts')!.query.get('companyId')).toBe('c1');
    await choose(/M3 screw/);
    expect(field(/^Name/).value).toBe('M3 screw');
    expect(field(/^SKU/).value).toBe('A-100');
    // The answer to the SKU names no SKU, so the address is asked too.
    await waitFor(() => expect(field(/^Unit price/).value).toBe('8'));
    expect(calls.filter((c) => c.path === '/lookup').map((c) => c.query.get('q'))).toEqual(['A-100', 'https://acme.example/A-100']);
    expect(screen.getByText('Filled from the parts catalog and an online store.')).toBeTruthy();
  });

  it('leaves the price empty when it is in another currency, and says so', async () => {
    show({ 'GET /lookup': price('USD') });
    await search('A-200');
    await choose(/M4 screw/);
    expect(await screen.findByText("The price found, 8 USD, is not in the order's currency, so it was not filled in.")).toBeTruthy();
    expect(field(/^Unit price/).value).toBe('');
  });

  it('tells that it is looking up, then that no price was found', async () => {
    let answer: (v: unknown) => void = () => undefined;
    const { calls } = show({ 'GET /lookup': () => new Promise((r) => { answer = r; }) });
    await search('A-200');
    await choose(/M4 screw/);
    await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
    expect(screen.getByText('Looking up product details in online stores…')).toBeTruthy();
    await act(async () => { answer({ ...price('TWD'), sku: 'A-200', unitPrice: null }); });
    expect(await screen.findByText('No price was found; enter it yourself.')).toBeTruthy();
    expect(screen.getByText('Filled from the parts catalog.')).toBeTruthy();
    fireEvent.change(field(/^Unit price/), { target: { value: '5' } });
    expect(screen.queryByText('No price was found; enter it yourself.')).toBeNull();
  });

  it('asks before replacing a typed name', async () => {
    show();
    await screen.findByLabelText(/^Find a part/);
    fireEvent.change(field(/^Name/), { target: { value: 'My screw' } });
    await search('M3');
    await choose(/M3 screw/);
    expect(field(/^Name/).value).toBe('My screw');
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite' }));
    expect(field(/^Name/).value).toBe('M3 screw');
  });

  it('has no search for a vendor that is not linked to a company', async () => {
    const { calls } = show({}, null);
    await waitFor(() => expect(calls.some((c) => c.path === '/vendors')).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByLabelText(/^Find a part/)).toBeNull();
    expect(calls.some((c) => c.path === '/supplier-parts')).toBe(false);
  });
});
