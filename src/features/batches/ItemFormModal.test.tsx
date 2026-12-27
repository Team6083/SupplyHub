import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { toaster } from '@team6083/ui';
import { apiError, batch, item, meAnswer, noAccessAnswer, renderWithHub, team } from '../../test/fakeApi';
import type { Item } from '../../api/procurementHub/types';
import { ItemFormModal } from './ItemFormModal';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

const meta = (lookupEnabled: boolean) => ({ build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'], lookupEnabled, emailEnabled: false });
const found = { name: 'Wheel 5in', vendorId: null, vendorName: 'Acme Store', sku: 'W-5', unitPrice: { amount: '12.5', currency: 'USD' }, url: 'https://acme.example/w5', inStock: true };

function show(routes: Record<string, unknown>) {
  return renderWithHub(<ItemFormModal open onClose={() => undefined} batch={batch()} team={team()} defaultSubgroupId="g1" />, { 'GET /vendors': { items: [] }, ...routes });
}
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement;

const query = () => screen.getByPlaceholderText(/SKU/) as HTMLInputElement;
// The finder is there once /meta has said that products can be looked up.
const finder = () => screen.findByRole('button', { name: 'Fill in manually' });
const enter = (q: string) => {
  fireEvent.change(query(), { target: { value: q } });
  fireEvent.keyDown(query(), { key: 'Enter' });
};
// Its name goes on with the hint in its second line.
const storeSearch = (q: string) => new RegExp(`^Search online stores for "${q}"`);
const searchStores = (q: string) => screen.queryByRole('button', { name: storeSearch(q) });

describe('ItemFormModal product lookup', () => {
  it('starts collapsed with only the query and the non-product fields', async () => {
    show({ 'GET /meta': meta(true) });
    await screen.findByRole('button', { name: 'Fill in manually' });
    expect(screen.queryByLabelText(/^Name/)).toBeNull();
    expect(screen.queryByLabelText(/^SKU/)).toBeNull();
    expect(screen.queryByLabelText(/^Unit price/)).toBeNull();
    expect(screen.queryByText('Vendor')).toBeNull();
    expect(field('Quantity')).toBeTruthy();
    expect(field('Purpose')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fill in manually' }));
    expect(field('Name')).toBeTruthy();
    expect(screen.queryByPlaceholderText(/SKU/)).toBeNull();
  });

  it('expands and fills on success, offers rather than replaces what was typed, and sends autoFilledFields on create', async () => {
    const { calls } = show({ 'GET /meta': meta(true), 'GET /lookup': found, 'POST /batches/b1/items': {} });
    await finder();
    expect(screen.queryByRole('button', { name: 'Look up' })).toBeNull();
    enter('https://acme.example/w5');
    await waitFor(() => expect(field('SKU').value).toBe('W-5'));
    expect(field('Unit price').value).toBe('12.5');
    expect(field('Vendor name').value).toBe('Acme Store');
    expect(field('Product URL').value).toBe('https://acme.example/w5');
    expect(screen.getByText('Filled from an online store.')).toBeTruthy();
    fireEvent.change(field('Name'), { target: { value: 'My wheel' } });
    const lookUp = screen.getByRole('button', { name: 'Look up' }) as HTMLButtonElement;
    fireEvent.click(lookUp);
    await waitFor(() => expect(lookUp.disabled).toBe(false));
    expect(calls.filter((c) => c.path === '/lookup')).toHaveLength(2);
    expect(field('Name').value).toBe('My wheel');
    expect(screen.queryByRole('button', { name: 'Overwrite' })).toBeNull();
    expect(screen.getByText('Store: Wheel 5in')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use Wheel 5in for Name' }));
    expect(field('Name').value).toBe('Wheel 5in');
    // The server is not told that an edited field was filled by the lookup.
    fireEvent.change(field('SKU'), { target: { value: 'W-6' } });
    fireEvent.change(field('Purpose'), { target: { value: 'Robot' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')?.body as { autoFilledFields: string[] };
    expect(body.autoFilledFields.sort()).toEqual(['estimatedUnitPrice', 'name', 'vendorId']);
  });

  it('expands with a non-blocking message when the lookup fails', async () => {
    show({ 'GET /meta': meta(true), 'GET /lookup': apiError(404, 'lookup_not_found') });
    await finder();
    fireEvent.change(query(), { target: { value: 'nope-123' } });
    fireEvent.click(searchStores('nope-123')!);
    expect(await screen.findByText(/No product was found/)).toBeTruthy();
    expect(screen.queryByText('Looking up product details in online stores…')).toBeNull();
    expect(field('Name').disabled).toBe(false);
    expect(field('SKU').value).toBe('nope-123');
  });

  it('offers typed text as a SKU and looks it up on Enter, without saving the item', async () => {
    const { calls } = show({ 'GET /meta': meta(true), 'GET /lookup': { ...found, unitPrice: null } });
    await finder();
    expect(screen.queryByRole('button', { name: /Search online stores/ })).toBeNull();
    fireEvent.change(query(), { target: { value: 'https://acme.example/w5' } });
    expect(screen.queryByRole('button', { name: /Search online stores/ })).toBeNull();
    fireEvent.change(query(), { target: { value: 'W-5' } });
    expect(searchStores('W-5')).toBeTruthy();
    fireEvent.keyDown(query(), { key: 'Enter' });
    expect(await screen.findByText('No price was found; enter it yourself.')).toBeTruthy();
    expect(screen.getByText('Filled from an online store.')).toBeTruthy();
    expect(calls.find((c) => c.path === '/lookup')!.query.get('q')).toBe('W-5');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(field('Unit price'), { target: { value: '3' } });
    expect(screen.queryByText('No price was found; enter it yourself.')).toBeNull();
  });

  const lookUpButton = () => screen.getByRole('button', { name: 'Look up' }) as HTMLButtonElement;
  const lookUpUrl = async (url: string) => {
    fireEvent.change(field('Product URL'), { target: { value: url } });
    fireEvent.click(lookUpButton());
    await waitFor(() => expect(lookUpButton().disabled).toBe(false));
  };
  const first = 'https://acme.example/w5';
  const second = 'https://acme.example/z9';

  it('writes the found SKU over a differently written query, offering nothing', async () => {
    show({ 'GET /meta': meta(true), 'GET /lookup': found });
    await finder();
    enter('w-5');
    await waitFor(() => expect(field('SKU').value).toBe('W-5'));
    expect(screen.queryByRole('button', { name: /for SKU$|^Undo SKU/ })).toBeNull();
  });

  it('only offers what differs from the values of an edited item', async () => {
    const { calls } = renderWithHub(<ItemFormModal open onClose={() => undefined} batch={batch()} team={team()} defaultSubgroupId="g1" item={item(1, { sku: 'OLD', purpose: 'Robot' })} />, {
      'GET /vendors': { items: [] }, 'GET /meta': meta(true), 'GET /lookup': found, 'PUT /items/i1': item(1),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Look up' }));
    expect(await screen.findByRole('button', { name: 'Use W-5 for SKU' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use Wheel 5in for Name' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use Acme Store for Vendor' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use 12.5 USD for Unit price' })).toBeTruthy();
    expect(field('Name').value).toBe('Item 1');
    expect(field('SKU').value).toBe('OLD');
    expect(field('Vendor name').value).toBe('Acme');
    expect(field('Unit price').value).toBe('10');
    // What was empty is filled.
    expect(field('Product URL').value).toBe(first);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect((calls.find((c) => c.method === 'PUT')!.body as Record<string, unknown>).autoFilledFields).toBeUndefined();
  });

  it('replaces or clears what was filled for another product, and keeps what was typed', async () => {
    const other = { name: 'Washer', vendorId: null, vendorName: '', sku: '', unitPrice: null, url: second, inStock: null };
    show({ 'GET /meta': meta(true), 'GET /lookup': (_body: unknown, asked: URL) => (asked.searchParams.get('q') === first ? found : other) });
    await finder();
    enter(first);
    await waitFor(() => expect(field('SKU').value).toBe('W-5'));
    fireEvent.change(field('Name'), { target: { value: 'Mine' } });
    await lookUpUrl(second);
    expect(field('Name').value).toBe('Mine');
    expect(screen.getByRole('button', { name: 'Use Washer for Name' })).toBeTruthy();
    expect(field('SKU').value).toBe('');
    expect(field('Unit price').value).toBe('');
    expect((screen.getByLabelText('Currency') as HTMLSelectElement).value).toBe('TWD');
    expect((screen.getByLabelText('Vendor') as HTMLSelectElement).value).toBe('');
    expect(field('Product URL').value).toBe(second);
  });

  it('changes no field when a lookup fails, and keeps what the server is told', async () => {
    const { calls } = show({
      'GET /meta': meta(true), 'POST /batches/b1/items': {},
      'GET /lookup': (_body: unknown, asked: URL) => (asked.searchParams.get('q') === first ? found : apiError(404, 'lookup_not_found')),
    });
    await finder();
    enter(first);
    await waitFor(() => expect(field('SKU').value).toBe('W-5'));
    await lookUpUrl(second);
    expect(screen.getByText(/No product was found/)).toBeTruthy();
    expect(field('Name').value).toBe('Wheel 5in');
    expect(field('SKU').value).toBe('W-5');
    expect(field('Unit price').value).toBe('12.5');
    expect(field('Vendor name').value).toBe('Acme Store');
    fireEvent.change(field('Purpose'), { target: { value: 'Robot' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')!.body as { autoFilledFields: string[] };
    expect(body.autoFilledFields.sort()).toEqual(['estimatedUnitPrice', 'name', 'sku', 'vendorId']);
  });

  it('shows every field and no query box when the lookup is disabled', async () => {
    show({ 'GET /meta': meta(false) });
    await screen.findByLabelText(/^Name/);
    expect(field('Quantity')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Look up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fill in manually' })).toBeNull();
  });
});

describe('ItemFormModal purpose', () => {
  it('lets a member save an item whose purpose is already empty', async () => {
    const { calls } = renderWithHub(<ItemFormModal open onClose={() => undefined} batch={batch()} team={team()} defaultSubgroupId="g1" item={item(1, { purpose: '' })} />, {
      'GET /vendors': { items: [] }, 'GET /meta': meta(false), 'PUT /items/i1': item(1, { quantity: 4 }),
    });
    fireEvent.change(await screen.findByLabelText(/^Quantity/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ quantity: 4, purpose: '' }));
  });
});

describe('ItemFormModal save and resubmit', () => {
  it('is disabled with a hint until a returned item is edited', async () => {
    const returned = item(1, { status: 'returned', version: 3, review: { decision: 'returned', by: 'a', at: '2026-01-02T00:00:00Z', comment: 'fix', forced: false, atVersion: 3 } });
    renderWithHub(<ItemFormModal open onClose={() => undefined} batch={batch()} team={team()} defaultSubgroupId="g1" item={returned} resubmittable />, { 'GET /vendors': { items: [] }, 'GET /meta': meta(false) });
    const main = await screen.findByRole('button', { name: 'Save and resubmit' });
    expect((main as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Save options' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Edit the item before resubmitting it.')).toBeTruthy();
    fireEvent.change(field('Purpose'), { target: { value: 'changed' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Save and resubmit' }) as HTMLButtonElement).disabled).toBe(false));
  });
});

describe('ItemFormModal with things that are no longer offered', () => {
  const stale = team({ subgroups: [{ id: 'g1', name: 'Mechanical', aliases: [], active: true }, { id: 'g9', name: 'Old', aliases: [], active: false }] });
  const vendors = { items: [{ id: 'v9', name: 'Gone Co', active: false, aliases: [], defaultCurrency: 'TWD' }] };
  const old = item(1, { subgroupId: 'g9', vendorId: 'v9', vendorName: 'Gone Co', purpose: 'Robot' });
  const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
  const open = (props: { item?: Item; prefill?: Item }, routes: Record<string, unknown> = {}, onClose = () => undefined as void) =>
    renderWithHub(<ItemFormModal open onClose={onClose} batch={batch()} team={stale} defaultSubgroupId="g1" {...props} />, { 'GET /meta': meta(false), 'GET /vendors': vendors, ...routes });

  it('drops an inactive subgroup when copying an item', async () => {
    const { calls } = open({ prefill: old }, { 'POST /batches/b1/items': {} });
    await screen.findByRole('option', { name: 'Gone Co (inactive)' });
    expect(field('Vendor').value).toBe('v9');
    await click(screen.getByRole('button', { name: 'Add item' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ subgroupId: '', vendorId: 'v9' }));
  });

  it('marks an inactive subgroup and vendor of the edited item, and asks for another subgroup', async () => {
    open({ item: old });
    await screen.findByRole('option', { name: 'Gone Co (inactive)' });
    expect(field('Vendor').value).toBe('v9');
    expect(screen.getByRole('option', { name: 'Old (inactive)' })).toBeTruthy();
    expect(screen.getByText('This subgroup is inactive: choose another one.')).toBeTruthy();
    fireEvent.change(field('Subgroup'), { target: { value: 'g1' } });
    expect(screen.queryByText('This subgroup is inactive: choose another one.')).toBeNull();
  });

  it('says so and closes when Load latest finds the item gone', async () => {
    const info = vi.spyOn(toaster, 'info');
    const onClose = vi.fn();
    open({ item: item(1, { purpose: 'Robot' }) }, { 'PUT /items/i1': apiError(412, 'version_conflict'), 'GET /batches/b1/items': { items: [] } }, onClose);
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await click(await within(dialog).findByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(info).toHaveBeenCalledWith({ title: 'This item no longer exists.' });
    info.mockRestore();
  });
});

describe('ItemFormModal needed-by date', () => {
  const edit = async (over: Partial<Item>) => {
    const { calls } = renderWithHub(<ItemFormModal open onClose={() => undefined} batch={batch()} team={team()} defaultSubgroupId="g1" item={item(1, { purpose: 'Arm', ...over })} />, {
      'GET /vendors': { items: [] }, 'GET /meta': meta(false), 'PUT /items/i1': item(1),
    });
    await screen.findByLabelText(/^Needed by/);
    const save = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
      return (calls.find((c) => c.method === 'PUT')!.body as { neededBy: string | null }).neededBy;
    };
    return save;
  };

  it('sends the chosen date, a past one included', async () => {
    const save = await edit({});
    fireEvent.change(field('Needed by'), { target: { value: '2000-01-31' } });
    expect(await save()).toBe('2000-01-31');
  });

  it('sends null once the date is cleared', async () => {
    const save = await edit({ neededBy: '2026-03-01' });
    expect(field('Needed by').value).toBe('2026-03-01');
    fireEvent.click(screen.getByRole('button', { name: 'Clear needed-by date' }));
    expect(await save()).toBeNull();
  });
});

describe('ItemFormModal parts catalog', () => {
  const url = 'https://acme.example/a100';
  const supplierPart = (over: Record<string, unknown> = {}) => ({ id: 's1', partId: 'p1', companyId: 'c1', sku: 'A-100', url, gtin: null, packQuantity: '100', packUnit: null, status: 'active', ...over });
  const part = (id: string, name: string) => ({ id, name, unit: null, description: '', manufacturerParts: [] });
  const vendors = { items: [{ id: 'v1', name: 'Acme', active: true, aliases: [], defaultCurrency: 'USD', partbookCompanyId: 'c1' }] };
  const price = { name: 'Store title', vendorId: null, vendorName: 'Acme Store', sku: 'A-100', unitPrice: { amount: '12.5', currency: 'USD' }, url, inStock: null };
  const open = (routes: Record<string, unknown> = {}, lookupEnabled = false) =>
    show({
      'GET /meta': meta(lookupEnabled), 'GET /vendors': vendors, 'partbook GET /me': meAnswer(),
      'partbook GET /parts': { items: [part('p1', 'M3 screw')], nextCursor: null },
      'partbook GET /parts/p1/supplier-parts': { items: [supplierPart()] },
      'partbook GET /companies/c1': { id: 'c1', name: 'Acme' },
      'partbook GET /companies/c2': { id: 'c2', name: 'Other Shop' },
      'POST /batches/b1/items': {},
      ...routes,
    });
  // The box of the catalog with the lookup; alone, its placeholder ends in "or barcode".
  const BOTH = /barcode or https/;
  const search = async (text: string, box: RegExp = /or barcode$/) => fireEvent.change(await screen.findByPlaceholderText(box), { target: { value: text } });
  const choose = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
  const later = () => {
    let answer: (v: unknown) => void = () => undefined;
    const route = () => new Promise((r) => { answer = r; });
    return { route, answer: (v: unknown) => act(async () => { answer(v); await new Promise((r) => setTimeout(r, 20)); }) };
  };
  const submit = async (calls: { method: string; body: unknown }[]) => {
    if (!field('Unit price').value) fireEvent.change(field('Unit price'), { target: { value: '2' } });
    fireEvent.change(field('Purpose'), { target: { value: 'Robot' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    return calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
  };

  it('fills from the only supplier part, with its vendor, currency and pack size, and sends no lookup provenance', async () => {
    const { calls } = open();
    await search('screw');
    await choose(/M3 screw/);
    await waitFor(() => expect(field('Name').value).toBe('M3 screw'));
    expect(field('Vendor').value).toBe('v1');
    expect(field('SKU').value).toBe('A-100');
    expect(field('Product URL').value).toBe(url);
    expect((screen.getByLabelText('Currency') as HTMLSelectElement).value).toBe('USD');
    expect(screen.getByText('One unit of this SKU is a pack of 100.')).toBeTruthy();
    expect(screen.getByText('Filled from the parts catalog.')).toBeTruthy();
    // Nothing was looked up, so nothing is said about finding a price.
    expect(screen.getByText('Enter the unit price yourself.')).toBeTruthy();
    const body = await submit(calls);
    expect(body).toMatchObject({ name: 'M3 screw', vendorId: 'v1', sku: 'A-100', productUrl: url });
    expect(body.autoFilledFields).toBeUndefined();
    expect(body.lookupProvider).toBeUndefined();
    expect(calls.find((c) => c.path === '/parts')!.query.get('isPurchaseable')).toBe('true');
    expect(calls.some((c) => c.path === '/lookup')).toBe(false);
  });

  it('lets the user choose among several suppliers, naming one that is not a vendor yet', async () => {
    open({ 'partbook GET /parts/p1/supplier-parts': { items: [supplierPart(), supplierPart({ id: 's2', companyId: 'c2', sku: 'O-7', url: null, packQuantity: '1' })] } });
    await search('screw');
    await choose(/M3 screw/);
    await choose(/Other Shop/);
    await waitFor(() => expect(field('SKU').value).toBe('O-7'));
    expect((screen.getByLabelText('Vendor') as HTMLSelectElement).value).toBe('other');
    expect(field('Vendor name').value).toBe('Other Shop');
    expect(screen.queryByText(/is a pack of/)).toBeNull();
  });

  const twoSuppliers = { 'partbook GET /parts/p1/supplier-parts': { items: [supplierPart(), supplierPart({ id: 's2', companyId: 'c2', sku: 'O-7' })] } };
  // As a click does in a browser, unlike fireEvent alone: the button takes the focus first.
  const press = (el: HTMLElement) => {
    el.focus();
    fireEvent.click(el);
  };
  const part1 = () => screen.queryByRole('button', { name: /M3 screw/ });

  it('shows the suppliers in place of the results and the store search, and goes back to them', async () => {
    const { calls } = open({ ...twoSuppliers, 'GET /lookup': price }, true);
    await search('screw', BOTH);
    press(await screen.findByRole('button', { name: /M3 screw/ }));
    const first = await screen.findByRole('button', { name: /^Acme/ });
    expect(screen.getByRole('button', { name: /^Other Shop/ })).toBeTruthy();
    // Announced: the text is in a live region.
    expect(screen.getByText('"M3 screw" has several suppliers. Choose one.').closest('[role="status"]')).toBeTruthy();
    expect(part1()).toBeNull();
    expect(searchStores('screw')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(first));
    const box = screen.getByPlaceholderText(BOTH) as HTMLInputElement;
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.queryByLabelText(/^Name/)).toBeNull();
    expect(calls.some((c) => c.path === '/lookup' || c.method === 'POST')).toBe(false);
    press(screen.getByRole('button', { name: 'Back to the results' }));
    // At once, from what was already read.
    expect(part1()).toBeTruthy();
    expect(searchStores('screw')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Other Shop/ })).toBeNull();
    expect(box.value).toBe('screw');
    expect(document.activeElement).toBe(box);
  });

  it('goes back to searching when something is typed during the choice', async () => {
    open(twoSuppliers);
    await search('screw');
    await choose(/M3 screw/);
    await screen.findByRole('button', { name: /^Other Shop/ });
    await search('screws');
    expect(screen.queryByRole('button', { name: /^Other Shop/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to the results' })).toBeNull();
    expect(await screen.findByRole('button', { name: /M3 screw/ })).toBeTruthy();
  });

  it('leaves the focus where the user has put it while the suppliers were read', async () => {
    const slow = later();
    const { calls } = open({ 'partbook GET /parts/p1/supplier-parts': slow.route });
    await search('screw');
    press(await screen.findByRole('button', { name: /M3 screw/ }));
    field('Quantity').focus();
    await waitFor(() => expect(calls.some((c) => c.path === '/parts/p1/supplier-parts')).toBe(true));
    await slow.answer({ items: [supplierPart(), supplierPart({ id: 's2', companyId: 'c2', sku: 'O-7' })] });
    expect(await screen.findByRole('button', { name: /^Other Shop/ })).toBeTruthy();
    expect(document.activeElement).toBe(field('Quantity'));
  });

  it('shows the results again when the suppliers cannot be read', async () => {
    open({ 'partbook GET /parts/p1/supplier-parts': apiError(500, 'internal') }, true);
    await search('screw', BOTH);
    await choose(/M3 screw/);
    expect(await screen.findByText(/could not be searched/)).toBeTruthy();
    expect(part1()).toBeTruthy();
    expect(searchStores('screw')).toBeTruthy();
  });

  it('fills only the name of a part without a supplier, and says so', async () => {
    open({ 'partbook GET /parts/p1/supplier-parts': { items: [] } });
    await search('screw');
    await choose(/M3 screw/);
    await waitFor(() => expect(field('Name').value).toBe('M3 screw'));
    expect(field('SKU').value).toBe('');
    expect(field('Vendor').value).toBe('');
    expect(screen.getByText(/no supplier for this part/)).toBeTruthy();
  });

  it('keeps manual entry open when the catalog search fails', async () => {
    open({ 'partbook GET /parts': apiError(500, 'internal') });
    await search('screw');
    expect(await screen.findByText(/could not be searched/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fill in manually' }));
    expect(field('Name').value).toBe('');
  });

  it('asks the catalog nothing for a user without access to it', async () => {
    const { calls } = open({ 'partbook GET /me': noAccessAnswer(), 'GET /lookup': price }, true);
    await waitFor(() => expect(calls.some((c) => c.service === 'partbook')).toBe(true));
    await finder();
    fireEvent.change(query(), { target: { value: 'screw' } });
    expect(searchStores('screw')).toBeTruthy();
    enter(url);
    await waitFor(() => expect(field('SKU').value).toBe('A-100'));
    expect(calls.filter((c) => c.service === 'partbook').map((c) => c.path)).toEqual(['/me']);
  });

  it("takes the price and the store's name from the lookup, leaving the catalog values that are the same, and records only those", async () => {
    const { calls } = open({ 'GET /lookup': price }, true);
    await search('screw', BOTH);
    await choose(/M3 screw/);
    await waitFor(() => expect(field('Unit price').value).toBe('12.5'));
    expect(field('Name').value).toBe('Store title');
    expect(field('SKU').value).toBe('A-100');
    expect(field('Vendor').value).toBe('v1');
    // The store's address is the supplier's, so its name for the vendor is not offered.
    expect(screen.queryByRole('button', { name: /(for (Vendor|SKU|Product URL)$|^Undo (Vendor|SKU|Product URL))/ })).toBeNull();
    expect(calls.filter((c) => c.path === '/lookup').map((c) => c.query.get('q'))).toEqual(['A-100']);
    expect(screen.getByText('Filled from the parts catalog and an online store.')).toBeTruthy();
    const body = await submit(calls);
    expect((body.autoFilledFields as string[]).sort()).toEqual(['estimatedUnitPrice', 'name']);
    expect(body.lookupProvider).toBe('partfinder');
  });

  const useName = () => screen.queryByRole('button', { name: 'Use Store title for Name' });
  const changeBack = () => screen.queryByRole('button', { name: 'Undo Name: M3 screw' });
  const nameOffer = () => screen.queryByRole('button', { name: /for Name$|^Undo Name/ });
  const chooseScrew = async (routes: Record<string, unknown> = { 'GET /lookup': price }) => {
    const rendered = open(routes, true);
    await search('screw', BOTH);
    await choose(/M3 screw/);
    return rendered;
  };
  const filledFields = async (calls: { method: string; body: unknown }[]) => ((await submit(calls)).autoFilledFields as string[]).sort();

  it("fills in the store's name, offering the catalog's, without moving the focus", async () => {
    const { calls } = await chooseScrew();
    expect(await screen.findByText('Catalog: M3 screw')).toBeTruthy();
    expect(field('Name').value).toBe('Store title');
    expect(useName()).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(document.activeElement).not.toBe(field('Name'));
    expect(await filledFields(calls)).toEqual(['estimatedUnitPrice', 'name']);
  });

  it("changes back to the catalog's name, which the lookup did not fill", async () => {
    const { calls } = await chooseScrew();
    await screen.findByRole('button', { name: 'Undo Name: M3 screw' });
    fireEvent.click(changeBack()!);
    expect(field('Name').value).toBe('M3 screw');
    expect(screen.getByText('Store: Store title')).toBeTruthy();
    expect(changeBack()).toBeNull();
    // The form moves the focus a moment later.
    await waitFor(() => expect(document.activeElement).toBe(field('Name')));
    expect(await filledFields(calls)).toEqual(['estimatedUnitPrice']);
  });

  it("switches to the store's name again", async () => {
    const { calls } = await chooseScrew();
    await screen.findByRole('button', { name: 'Undo Name: M3 screw' });
    fireEvent.click(changeBack()!);
    fireEvent.click(useName()!);
    expect(field('Name').value).toBe('Store title');
    expect(changeBack()).toBeTruthy();
    expect(await filledFields(calls)).toEqual(['estimatedUnitPrice', 'name']);
  });

  it("offers the store's name once another one is typed, which the server is not told the lookup filled", async () => {
    const { calls } = await chooseScrew();
    await screen.findByRole('button', { name: 'Undo Name: M3 screw' });
    fireEvent.change(field('Name'), { target: { value: 'My screw' } });
    expect(useName()).toBeTruthy();
    fireEvent.change(field('Name'), { target: { value: ' Store title ' } });
    expect(useName()).toBeNull();
    expect(screen.getByRole('button', { name: 'Use M3 screw for Name' })).toBeTruthy();
    expect(await filledFields(calls)).toEqual(['estimatedUnitPrice']);
  });

  // Typing the catalog's name again is still an edit.
  it.each([['another name', ['My screw']], ["the catalog's name again", ['My screw', 'M3 screw']]])(
    'keeps what was edited to %s while the lookup was on its way', async (_case, typed) => {
      const lookup = later();
      const { calls } = await chooseScrew({ 'GET /lookup': lookup.route });
      await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
      for (const value of typed) fireEvent.change(field('Name'), { target: { value } });
      await lookup.answer(price);
      expect(field('Name').value).toBe(typed.at(-1));
      expect(screen.getByText('Store: Store title')).toBeTruthy();
      expect(await filledFields(calls)).toEqual(['estimatedUnitPrice']);
    });

  it("fills the store's name into a name cleared while the lookup was on its way", async () => {
    const lookup = later();
    const { calls } = await chooseScrew({ 'GET /lookup': lookup.route });
    await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
    fireEvent.change(field('Name'), { target: { value: '' } });
    await lookup.answer(price);
    expect(field('Name').value).toBe('Store title');
  });

  it.each([['the same name', ' M3 screw '], ['no name', '']])("keeps the catalog's name and offers nothing when the store gives %s", async (_case, name) => {
    await chooseScrew({ 'GET /lookup': { ...price, name } });
    await waitFor(() => expect(field('Unit price').value).toBe('12.5'));
    expect(field('Name').value).toBe('M3 screw');
    expect(nameOffer()).toBeNull();
  });

  it("takes the store's new name when the same product is looked up again, keeping the catalog's", async () => {
    await chooseScrew({
      'GET /lookup': (_body: unknown, asked: URL) => (asked.searchParams.get('q') === url ? { ...price, name: 'Page title' } : price),
    });
    await screen.findByRole('button', { name: 'Undo Name: M3 screw' });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    await waitFor(() => expect(field('Name').value).toBe('Page title'));
    expect(changeBack()).toBeTruthy();
    expect(field('SKU').value).toBe('A-100');
    expect(field('Vendor').value).toBe('v1');
  });

  it("takes the store's vendor, SKU and URL when it is another store, each of which can be undone", async () => {
    const elsewhere = { ...price, sku: 'B-9', url: 'https://other.example/x' };
    const { calls } = await chooseScrew({ 'GET /lookup': elsewhere });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo SKU: A-100' }));
    expect(field('SKU').value).toBe('A-100');
    await waitFor(() => expect(document.activeElement).toBe(field('SKU')));
    expect(screen.getByRole('button', { name: 'Use B-9 for SKU' })).toBeTruthy();
    expect(field('Product URL').value).toBe('https://other.example/x');
    expect(screen.getByRole('button', { name: `Undo Product URL: ${url}` })).toBeTruthy();
    expect(field('Vendor name').value).toBe('Acme Store');
    fireEvent.click(screen.getByRole('button', { name: 'Undo Vendor: Acme' }));
    expect(field('Vendor').value).toBe('v1');
    expect(screen.getByRole('button', { name: 'Use Acme Store for Vendor' })).toBeTruthy();
    expect(await filledFields(calls)).toEqual(['estimatedUnitPrice', 'name', 'productUrl']);
  });

  it('tells that it is looking up, then that no price was found', async () => {
    const lookup = later();
    const { calls } = open({ 'GET /lookup': lookup.route }, true);
    await search('screw', BOTH);
    await choose(/M3 screw/);
    await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
    expect(screen.getByText('Looking up product details in online stores…')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Look up' }) as HTMLButtonElement).disabled).toBe(true);
    await lookup.answer({ ...price, name: 'M3 screw', unitPrice: null });
    expect(screen.queryByText('Looking up product details in online stores…')).toBeNull();
    expect(screen.getByText('Filled from the parts catalog.')).toBeTruthy();
    expect(screen.getByText('No price was found; enter it yourself.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Look up' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('opens the fields as soon as a lookup starts', async () => {
    const lookup = later();
    const { calls } = show({ 'GET /meta': meta(true), 'GET /lookup': lookup.route });
    await finder();
    enter(url);
    expect(screen.getByText('Looking up product details in online stores…')).toBeTruthy();
    expect(field('Name').value).toBe('');
    expect(field('Product URL').value).toBe(url);
    await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
    await lookup.answer(price);
    expect(field('Unit price').value).toBe('12.5');
    expect(field('Name').value).toBe('Store title');
    expect(field('SKU').value).toBe('A-100');
    expect(field('Vendor name').value).toBe('Acme Store');
  });

  it('does not take Enter as a SKU lookup while matching parts are on their way or listed', async () => {
    const { calls } = open({ 'GET /lookup': price }, true);
    await search('screw', BOTH);
    const box = screen.getByPlaceholderText(BOTH);
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByRole('button', { name: /M3 screw/ });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.queryByText('Looking up product details in online stores…')).toBeNull();
    expect(calls.some((c) => c.path === '/lookup' || c.method === 'POST')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: storeSearch('screw') }));
    // The typed text was only the query: the SKU that was found takes its place.
    await waitFor(() => expect(field('Unit price').value).toBe('12.5'));
    expect(field('SKU').value).toBe('A-100');
    expect(calls.find((c) => c.path === '/lookup')!.query.get('q')).toBe('screw');
  });

  it('looks a SKU up on Enter when no part matches', async () => {
    const { calls } = open({ 'partbook GET /parts': { items: [], nextCursor: null }, 'GET /lookup': price }, true);
    await search('A-100', BOTH);
    await screen.findByText('No matching part.');
    fireEvent.keyDown(screen.getByPlaceholderText(BOTH), { key: 'Enter' });
    await waitFor(() => expect(field('SKU').value).toBe('A-100'));
    expect(calls.find((c) => c.path === '/lookup')!.query.get('q')).toBe('A-100');
  });

  it('offers the store search only once the catalog search has answered', async () => {
    const parts = later();
    const { calls } = open({ 'partbook GET /parts': parts.route }, true);
    await search('screw', BOTH);
    // Still waiting for typing to pause, then for the answer.
    expect(screen.getByText('Searching the parts catalog…')).toBeTruthy();
    expect(searchStores('screw')).toBeNull();
    await waitFor(() => expect(calls.some((c) => c.path === '/parts')).toBe(true));
    expect(searchStores('screw')).toBeNull();
    await parts.answer({ items: [part('p1', 'M3 screw')], nextCursor: null });
    expect(await screen.findByRole('button', { name: /M3 screw/ })).toBeTruthy();
    expect(await screen.findByRole('button', { name: storeSearch('screw') })).toBeTruthy();
    expect(screen.queryByText('Searching the parts catalog…')).toBeNull();
  });

  it('still offers the store search when the catalog search fails', async () => {
    open({ 'partbook GET /parts': apiError(500, 'internal') }, true);
    await search('A-100', BOTH);
    expect(await screen.findByText(/could not be searched/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: storeSearch('A-100') })).toBeTruthy();
  });

  it('keeps a price typed while the lookup was on its way', async () => {
    const lookup = later();
    const { calls } = open({ 'GET /lookup': lookup.route }, true);
    await search('screw', BOTH);
    await choose(/M3 screw/);
    await waitFor(() => expect(calls.some((c) => c.path === '/lookup')).toBe(true));
    fireEvent.change(field('Unit price'), { target: { value: '3' } });
    await lookup.answer(price);
    expect(field('Unit price').value).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: 'Use 12.5 USD for Unit price' }));
    expect(field('Unit price').value).toBe('12.5');
    await waitFor(() => expect(document.activeElement).toBe(field('Unit price')));
    expect(await filledFields(calls)).toEqual(['estimatedUnitPrice', 'name']);
  });

  it('drops the answer for a part chosen before another one', async () => {
    const slow = later();
    const { calls } = open({
      'partbook GET /parts': { items: [part('p1', 'M3 screw'), part('p2', 'M3 washer')], nextCursor: null },
      'partbook GET /parts/p1/supplier-parts': slow.route,
      'partbook GET /parts/p2/supplier-parts': { items: [] },
    });
    await search('M3');
    await choose(/M3 screw/);
    await waitFor(() => expect(calls.some((c) => c.path === '/parts/p1/supplier-parts')).toBe(true));
    // The results are gone while the part is read; typing brings them back.
    expect(screen.queryByRole('button', { name: /M3 washer/ })).toBeNull();
    await search('M3 ');
    await choose(/M3 washer/);
    await waitFor(() => expect(field('Name').value).toBe('M3 washer'));
    await slow.answer({ items: [supplierPart()] });
    expect(field('Name').value).toBe('M3 washer');
    expect(field('SKU').value).toBe('');
  });

  it('completes a pasted URL from the one supplier part with the SKU the lookup found', async () => {
    const { calls } = open({
      'GET /lookup': { ...price, name: '', vendorName: '' },
      'partbook GET /supplier-parts': { items: [{ ...supplierPart(), part: { id: 'p1', name: 'M3 screw', status: 'active' } }], nextCursor: null },
    }, true);
    // The pasting itself is stopped: the lookup writes the URL into its field.
    expect(fireEvent.paste(await screen.findByPlaceholderText(BOTH), { clipboardData: { getData: () => url } })).toBe(false);
    await waitFor(() => expect(field('Name').value).toBe('M3 screw'));
    expect(field('Vendor').value).toBe('v1');
    expect(field('Unit price').value).toBe('12.5');
    expect(screen.getByText('Filled from the parts catalog and an online store.')).toBeTruthy();
    expect(calls.find((c) => c.path === '/supplier-parts')!.query.get('sku')).toBe('A-100');
    const body = await submit(calls);
    expect((body.autoFilledFields as string[]).sort()).toEqual(['estimatedUnitPrice', 'sku']);
  });
});
