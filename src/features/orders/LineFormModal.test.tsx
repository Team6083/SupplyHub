import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { resetWrittenVersions } from '../../api/versioned';
import { meAnswer, renderWithHub, type Routes } from '../../test/fakeApi';
import { LineFormModal } from './LineFormModal';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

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

  it("keeps a typed name, offering the catalog's", async () => {
    show();
    await screen.findByLabelText(/^Find a part/);
    fireEvent.change(field(/^Name/), { target: { value: 'My screw' } });
    await search('M3');
    await choose(/M3 screw/);
    expect(field(/^Name/).value).toBe('My screw');
    expect(field(/^SKU/).value).toBe('A-100');
    expect(screen.queryByRole('button', { name: 'Overwrite' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use M3 screw for Name' }));
    expect(field(/^Name/).value).toBe('M3 screw');
  });

  const useName = () => screen.queryByRole('button', { name: 'Use Store M3 for Name' });
  // The store knows the M3 screw by another name, and the M4 screw by none.
  const named = (_body: unknown, url: URL) => (url.searchParams.get('q') === 'A-100'
    ? { ...price('TWD'), sku: 'A-100', name: 'Store M3' }
    : { ...price('TWD'), sku: 'A-200' });

  const changeBack = () => screen.queryByRole('button', { name: 'Undo Name: M3 screw' });
  const nameOffer = () => screen.queryByRole('button', { name: /for Name$|^Undo Name/ });
  const chooseNext = async () => {
    await search('M4');
    await choose(/M4 screw/);
    expect(field(/^SKU/).value).toBe('A-200');
  };
  /** The lookup of the M3 screw, answered when the test says so. */
  const late = () => {
    let answer: (v: unknown) => void = () => undefined;
    const route = () => new Promise((r) => { answer = r; });
    const arrive = (name: string) => act(async () => {
      answer({ ...price('TWD'), sku: 'A-100', name });
      await new Promise((r) => setTimeout(r, 20));
    });
    return { route, arrive };
  };

  it("fills in the store's name, changes back and forth, and keeps the one that was taken on the next choice", async () => {
    show({ 'GET /lookup': named });
    await search('M3');
    await choose(/M3 screw/);
    expect(await screen.findByText('Catalog: M3 screw')).toBeTruthy();
    expect(field(/^Name/).value).toBe('Store M3');
    expect(document.activeElement).not.toBe(field(/^Name/));
    fireEvent.click(changeBack()!);
    expect(field(/^Name/).value).toBe('M3 screw');
    expect(screen.getByText('Store: Store M3')).toBeTruthy();
    // The form moves the focus a moment later.
    await waitFor(() => expect(document.activeElement).toBe(field(/^Name/)));
    fireEvent.click(useName()!);
    expect(field(/^Name/).value).toBe('Store M3');
    expect(changeBack()).toBeTruthy();
    await chooseNext();
    expect(field(/^Name/).value).toBe('Store M3');
    expect(screen.getByRole('button', { name: 'Use M4 screw for Name' })).toBeTruthy();
  });

  it('lets the next choice replace a name that was filled in', async () => {
    show({ 'GET /lookup': named });
    await search('M3');
    await choose(/M3 screw/);
    await screen.findByRole('button', { name: 'Undo Name: M3 screw' });
    await chooseNext();
    expect(field(/^Name/).value).toBe('M4 screw');
    expect(nameOffer()).toBeNull();
  });

  it("clears the price of the previous choice, but not a typed one", async () => {
    show({
      'GET /lookup': (_body: unknown, url: URL) => (url.searchParams.get('q') === 'A-100'
        ? { ...price('TWD'), sku: 'A-100' }
        : { ...price('TWD'), sku: 'A-200', unitPrice: null }),
    });
    await search('M3');
    await choose(/M3 screw/);
    await waitFor(() => expect(field(/^Unit price/).value).toBe('8'));
    await chooseNext();
    expect(field(/^Unit price/).value).toBe('');
    fireEvent.change(field(/^Unit price/), { target: { value: '5' } });
    await search('M3');
    await choose(/^M3 screw/);
    expect(await screen.findByRole('button', { name: 'Use 8 TWD for Unit price' })).toBeTruthy();
    expect(field(/^Unit price/).value).toBe('5');
  });

  it("says that the store was used when only its name was, the price being in another currency", async () => {
    show({ 'GET /lookup': { ...price('USD'), sku: 'A-100', name: 'Store M3' } });
    await search('M3');
    await choose(/M3 screw/);
    expect(await screen.findByText('Filled from the parts catalog and an online store.')).toBeTruthy();
    expect(field(/^Name/).value).toBe('Store M3');
    expect(field(/^Unit price/).value).toBe('');
  });

  // Typing the catalog's name again is still an edit.
  it.each([['another name', ['My screw']], ["the catalog's name again", ['My screw', 'M3 screw']]])(
    'keeps what was edited to %s while the lookup was on its way', async (_case, typed) => {
      const lookup = late();
      const { calls } = show({ 'GET /lookup': lookup.route });
      await search('M3');
      await choose(/M3 screw/);
      await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
      for (const value of typed) fireEvent.change(field(/^Name/), { target: { value } });
      await lookup.arrive('Store M3');
      expect(field(/^Name/).value).toBe(typed.at(-1));
      expect(screen.getByText('Store: Store M3')).toBeTruthy();
    });

  it.each([['the same name', ' M3 screw '], ['no name', '']])("keeps the catalog's name and offers nothing when the store gives %s", async (_case, name) => {
    show({ 'GET /lookup': { ...price('TWD'), sku: 'A-100', name } });
    await search('M3');
    await choose(/M3 screw/);
    await waitFor(() => expect(field(/^Unit price/).value).toBe('8'));
    expect(field(/^Name/).value).toBe('M3 screw');
    expect(nameOffer()).toBeNull();
  });

  it('drops the offer on a new choice', async () => {
    show({ 'GET /lookup': named });
    await search('M3');
    await choose(/M3 screw/);
    await screen.findByRole('button', { name: 'Undo Name: M3 screw' });
    await search('M4');
    await choose(/M4 screw/);
    expect(changeBack()).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(changeBack()).toBeNull();
    expect(useName()).toBeNull();
  });

  it('makes no offer from the late answer for an earlier choice', async () => {
    let answer: (v: unknown) => void = () => undefined;
    const { calls } = show({
      'GET /lookup': (_body: unknown, url: URL) => (url.searchParams.get('q') === 'A-100'
        ? new Promise((r) => { answer = r; })
        : { ...price('TWD'), sku: 'A-200' }),
    });
    await search('M3');
    await choose(/M3 screw/);
    await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
    await search('M4');
    await choose(/M4 screw/);
    await act(async () => {
      answer({ ...price('TWD'), sku: 'A-100', name: 'Store M3' });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(field(/^Name/).value).toBe('M4 screw');
    expect(useName()).toBeNull();
    expect(changeBack()).toBeNull();
  });

  it("offers the store's name beside a typed one, whatever the price", async () => {
    show({ 'GET /lookup': { ...price('USD'), sku: 'A-100', name: 'Store M3' } });
    await screen.findByLabelText(/^Find a part/);
    fireEvent.change(field(/^Name/), { target: { value: 'My screw' } });
    await search('M3');
    await choose(/M3 screw/);
    // The SKU's answer is in another currency, which is said once it has come.
    expect(await screen.findByText(/is not in the order's currency/)).toBeTruthy();
    expect(field(/^Name/).value).toBe('My screw');
    expect(useName()).toBeTruthy();
    expect(screen.queryByRole('button', { name: /for Unit price$/ })).toBeNull();
  });

  it('has no search for a vendor that is not linked to a company', async () => {
    const { calls } = show({}, null);
    await waitFor(() => expect(calls.some((c) => c.path === '/vendors')).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByLabelText(/^Find a part/)).toBeNull();
    expect(calls.some((c) => c.path === '/supplier-parts')).toBe(false);
  });
});

describe('LineFormModal units per pack', () => {
  const stored = { id: 'l1', teamId: 't1', itemId: null, name: 'M3 screw', sku: 'A-100', quantity: 1, unitsPerPack: 30, unitPrice: '10' } as unknown as VendorOrderLine;
  const teams = [{ id: 't1', name: 'Robotics' }] as never;
  const edit = async (status: 'draft' | 'placed') => {
    const r = renderWithHub(<LineFormModal order={{ ...order, status }} teams={teams} line={stored} open onClose={() => undefined} />, {
      'GET /meta': { baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false },
      'GET /vendors': { items: [] },
      'partbook GET /me': meAnswer(),
      'PUT /vendor-order-lines/l1': order,
    });
    await screen.findByLabelText(/^Units per pack/);
    return r;
  };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const sent = (calls: Awaited<ReturnType<typeof edit>>['calls']) => calls.find((c) => c.method === 'PUT')?.body;

  it('sends an edited pack size on a draft', async () => {
    const { calls } = await edit('draft');
    fireEvent.change(field(/^Units per pack/), { target: { value: '50' } });
    save();
    await waitFor(() => expect(sent(calls)).toMatchObject({ quantity: 1, unitsPerPack: 50 }));
  });

  it('sends the stored pack size on a placed order, where it is locked', async () => {
    const { calls } = await edit('placed');
    expect(field(/^Units per pack/).disabled).toBe(true);
    fireEvent.change(field(/^Name/), { target: { value: 'M3 screws' } });
    save();
    await waitFor(() => expect(sent(calls)).toMatchObject({ name: 'M3 screws', unitsPerPack: 30 }));
  });

  it('shows the total in item units while the pack size is above 1', async () => {
    await edit('draft');
    expect(screen.getByText('1 × 30 = 30 units')).toBeTruthy();
    fireEvent.change(field(/^Quantity/), { target: { value: '3' } });
    expect(screen.getByText('3 × 30 = 90 units')).toBeTruthy();
    fireEvent.change(field(/^Units per pack/), { target: { value: '1' } });
    expect(screen.queryByText(/ units$/)).toBeNull();
  });

  const packed = (id: string, sku: string, name: string, packQuantity: string, packUnit: string | null = null) => ({ ...supplierPart(id, sku, name), packQuantity, packUnit });
  const catalogParts = {
    'partbook GET /supplier-parts': { items: [packed('s1', 'A-100', 'M3 screw', '30'), supplierPart('s2', 'A-200', 'M4 screw'), packed('s3', 'A-300', 'Wire', '5', 'm')], nextCursor: null },
  };

  it('fills the pack size from the catalog, and goes back to 1 for a product without one', async () => {
    show(catalogParts);
    await search('M3');
    await choose(/M3 screw/);
    expect(field(/^Units per pack/).value).toBe('30');
    await search('M4');
    await choose(/M4 screw/);
    expect(field(/^Units per pack/).value).toBe('1');
  });

  it("keeps a typed pack size, offering the catalog's", async () => {
    show(catalogParts);
    await screen.findByLabelText(/^Find a part/);
    fireEvent.change(field(/^Units per pack/), { target: { value: '10' } });
    await search('M3');
    await choose(/M3 screw/);
    expect(field(/^Units per pack/).value).toBe('10');
    fireEvent.click(screen.getByRole('button', { name: 'Use 30 for Units per pack' }));
    expect(field(/^Units per pack/).value).toBe('30');
  });

  it.each([['m', '5'], ['cm', '1']])("fills a measured pack only when the part's unit is its unit (part in %s)", async (unit, filled) => {
    const { calls } = show({ ...catalogParts, 'partbook GET /parts/p-s3': { id: 'p-s3', unit } });
    await search('Wire');
    await choose(/Wire/);
    await waitFor(() => expect(calls.some((c) => c.path === '/parts/p-s3')).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(field(/^Units per pack/).value).toBe(filled);
  });
});
