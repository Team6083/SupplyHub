import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Part } from '../../api/partbook/generated/model';
import i18n from '../../i18n';
import { apiError, me, meAnswer, renderWithApi, renderWithHub, type Call } from '../../test/fakeApi';
import { PartCreateDialog } from './PartCreateDialog';

beforeAll(() => void i18n.changeLanguage('en'));

const at = '2026-01-01T00:00:00Z';
const meta = (lookupEnabled: boolean) => ({ build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled, emailEnabled: false });
const url = 'https://acme.example/w5';
const found = { name: 'Wheel 5in', vendorId: null as string | null, vendorName: 'Acme Store', sku: 'W-5', unitPrice: { amount: '12.5', currency: 'TWD' }, url, inStock: true };
const company = (id: string, name: string, aliases: string[] = []) => ({ id, name, aliases, isSupplier: true, isManufacturer: false, version: 1 });
const template = { id: 't1', name: 'Wheel', categoryId: 'cat', unit: null, trackingMode: 'quantity', variantParameters: [] } as unknown as Part;
const made = { id: 'p9', name: 'Wheel 5in', categoryId: 'cat', variantOfId: 't1', version: 1, createdAt: at, updatedAt: at };
const link = { id: 's1', partId: 'p9', companyId: 'c1', version: 1 };

const routes: Record<string, unknown> = {
  'partbook GET /me': meAnswer({ isMaintainer: true }),
  'procurementHub GET /me': me(),
  'GET /meta': meta(true),
  'GET /lookup': found,
  'GET /vendors': { items: [] },
  'GET /categories': { items: [{ id: 'cat', name: 'Hardware', parentId: null, ancestorIds: [], version: 1 }] },
  'GET /parameter-templates': { items: [] },
  'GET /units': { items: [] },
  'GET /companies': { items: [company('c1', 'Acme Store')], nextCursor: null },
  'GET /companies/c1': company('c1', 'Acme Store'),
  'GET /supplier-parts': { items: [], nextCursor: null },
  'POST /parts': made,
  'POST /parts/p9/supplier-parts': link,
};

function show(over: Record<string, unknown> = {}, templatePart: Part | null = template) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const view = renderWithHub(
    <MemoryRouter><PartCreateDialog templatePart={templatePart} onClose={onClose} onCreated={onCreated} /></MemoryRouter>,
    { ...routes, ...over },
  );
  return { ...view, onClose, onCreated };
}

const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement;
const supplierCombobox = () => screen.getByRole('combobox', { name: /^Supplier/ }) as HTMLInputElement;
const box = () => screen.findByRole('textbox', { name: /^Look up a product/ });
const lookUp = async (q: string) => {
  const input = await box();
  fireEvent.change(input, { target: { value: q } });
  return fireEvent.keyDown(input, { key: 'Enter' });
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));
const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');
const supplierGroup = () => screen.findByRole('group', { name: 'Supplier part' });

describe('PartCreateDialog product lookup', () => {
  it('has no box and asks purchasing nothing more without access to it', async () => {
    const { calls } = show({ 'procurementHub GET /me': apiError(403, 'missing_role') });
    await waitFor(() => expect(calls.some((c) => c.service === 'procurementHub')).toBe(true));
    expect(await screen.findByLabelText(/^Name/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Look up' })).toBeNull();
    expect(calls.filter((c) => c.service === 'procurementHub').map((c) => c.path)).toEqual(['/me']);
  });

  it('has no box where purchasing is not configured', async () => {
    const { calls } = renderWithApi(<PartCreateDialog onClose={() => undefined} onCreated={() => undefined} />, routes);
    expect(await screen.findByLabelText(/^Name/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Look up' })).toBeNull();
    expect(calls.some((c) => c.service === 'procurementHub')).toBe(false);
  });

  it('has no box while lookup is disabled', async () => {
    const { calls } = show({ 'GET /meta': meta(false) });
    await waitFor(() => expect(calls.some((c) => c.path === '/meta')).toBe(true));
    expect(await screen.findByLabelText(/^Name/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Look up' })).toBeNull();
    expect(calls.some((c) => c.path === '/lookup')).toBe(false);
  });

  it('fills what was not typed, offers the rest, and looks up on Enter without saving', async () => {
    const { calls } = show();
    await box();
    fireEvent.change(field('Name'), { target: { value: 'My wheel' } });
    // The default, which would submit the form, is prevented.
    expect(await lookUp(url)).toBe(false);
    await supplierGroup();
    expect(field('SKU').value).toBe('W-5');
    expect(field('Link').value).toBe(url);
    expect(field('Barcode').value).toBe('');
    expect(field('Pack quantity').value).toBe('1');
    await waitFor(() => expect(supplierCombobox().value).toBe('Acme Store'));
    expect(field('Name').value).toBe('My wheel');
    fireEvent.click(screen.getByRole('button', { name: 'Use Wheel 5in for Name' }));
    expect(field('Name').value).toBe('Wheel 5in');
    expect(posts(calls)).toHaveLength(0);
  });

  it('replaces what the last lookup filled with another product', async () => {
    const other = { ...found, name: 'Washer', vendorName: '', sku: '', url: 'https://acme.example/z9' };
    show({ 'GET /lookup': (_b: unknown, asked: URL) => (asked.searchParams.get('q') === 'W-5' ? found : other) });
    await lookUp('W-5');
    await supplierGroup();
    fireEvent.change(field('Pack quantity'), { target: { value: '10' } });
    await lookUp('Z-9');
    await waitFor(() => expect(field('Name').value).toBe('Washer'));
    expect(field('SKU').value).toBe('');
    expect(field('Link').value).toBe('https://acme.example/z9');
    await waitFor(() => expect(supplierCombobox().value).toBe(''));
    expect(field('Pack quantity').value).toBe('10');
  });

  it('takes the company its vendor is linked to', async () => {
    show({
      'GET /lookup': { ...found, vendorId: 'v1', vendorName: 'ACME' },
      'GET /vendors': { items: [{ id: 'v1', name: 'ACME', active: true, partbookCompanyId: 'c2' }] },
      'GET /companies/c2': company('c2', 'Acme Fasteners'),
    });
    await lookUp(url);
    await supplierGroup();
    await waitFor(() => expect(supplierCombobox().value).toBe('Acme Fasteners'));
  });

  it('takes a company by its alias, whatever the case', async () => {
    show({ 'GET /companies': { items: [company('c1', 'Acme Fasteners', ['acme STORE'])], nextCursor: null }, 'GET /companies/c1': company('c1', 'Acme Fasteners') });
    await lookUp(url);
    await supplierGroup();
    await waitFor(() => expect(supplierCombobox().value).toBe('Acme Fasteners'));
  });

  it('leaves an unknown company to the user, and sends nothing until it is chosen', async () => {
    const { calls } = show({ 'GET /companies': { items: [], nextCursor: null } });
    await lookUp(url);
    await supplierGroup();
    expect(screen.getByText('Found at Acme Store. Choose the supplier company.')).toBeTruthy();
    expect(supplierCombobox().value).toBe('');
    save();
    await waitFor(() => expect(supplierCombobox().getAttribute('aria-invalid')).toBe('true'));
    expect(posts(calls)).toHaveLength(0);
  });

  it('fills the barcode that was looked up, and creates the part and then the supplier part', async () => {
    const { calls, onCreated } = show();
    await lookUp('4006381 333931');
    await supplierGroup();
    expect(field('Barcode').value).toBe('4006381333931');
    expect(calls.find((c) => c.path === '/lookup')!.query.get('q')).toBe('4006381333931');
    save();
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(posts(calls).map((c) => [c.path, c.body])).toEqual([
      ['/parts', {
        name: 'Wheel 5in', categoryId: 'cat', unit: null, trackingMode: 'quantity', isTemplate: false, isVirtual: false,
        isPurchaseable: true, isAssembly: false, variantOfId: 't1',
      }],
      ['/parts/p9/supplier-parts', { companyId: 'c1', manufacturerPartId: null, sku: 'W-5', url, gtin: '4006381333931', packQuantity: '1', packUnit: null }],
    ]);
  });

  it('creates the part only when the supplier part is unticked', async () => {
    const { calls, onCreated } = show();
    await lookUp(url);
    await supplierGroup();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also add it as a supplier part' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Supplier part' })).toBeNull());
    save();
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(posts(calls).map((c) => c.path)).toEqual(['/parts']);
  });

  const failing = () => {
    let tries = 0;
    return () => (tries++ === 0 ? apiError(409, 'duplicate', { fields: [{ field: 'sku', code: 'duplicate' }], value: 'W-5' }) : link);
  };
  const saveAndFail = async () => {
    await lookUp(url);
    await supplierGroup();
    await waitFor(() => expect(supplierCombobox().value).toBe('Acme Store'));
    save();
    await screen.findByText(/The part was created, but its supplier part was not/);
  };

  it('retries only the supplier part after it failed', async () => {
    const { calls, onCreated } = show({ 'POST /parts/p9/supplier-parts': failing() });
    await saveAndFail();
    await waitFor(() => expect(field('SKU').getAttribute('aria-invalid')).toBe('true'));
    expect(field('Name').matches(':disabled')).toBe(true);
    expect((await box() as HTMLInputElement).disabled).toBe(true);
    expect(onCreated).not.toHaveBeenCalled();
    fireEvent.change(field('SKU'), { target: { value: 'W-6' } });
    save();
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(posts(calls).map((c) => c.path)).toEqual(['/parts', '/parts/p9/supplier-parts', '/parts/p9/supplier-parts']);
  });

  it('goes on to the new part when closed after the supplier part failed', async () => {
    const { onClose, onCreated } = show({ 'POST /parts/p9/supplier-parts': failing() });
    await saveAndFail();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'p9' })));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores the answer to an older lookup', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const slow = new Promise((resolve) => { answer = resolve; });
    const { calls } = show({ 'GET /lookup': (_b: unknown, asked: URL) => (asked.searchParams.get('q') === 'OLD' ? slow : found) });
    await lookUp('OLD');
    await lookUp('W-5');
    await supplierGroup();
    answer({ ...found, name: 'Old answer', sku: 'OLD' });
    await waitFor(() => expect(calls.filter((c) => c.path === '/lookup')).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(field('Name').value).toBe('Wheel 5in');
    expect(field('SKU').value).toBe('W-5');
  });

  it('says so when nothing is found', async () => {
    show({ 'GET /lookup': apiError(404, 'lookup_not_found') });
    await lookUp('nope');
    expect(await screen.findByText(/No product was found/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Supplier part' })).toBeNull();
    expect(field('Name').disabled).toBe(false);
  });

  const listed = (over: Record<string, unknown>) => ({ 'GET /supplier-parts': { items: [{ ...link, partId: 'p1', sku: 'W-5', url: null, part: { id: 'p1', name: 'Old wheel' }, ...over }], nextCursor: null } });

  it('points to the part that already has this supplier part', async () => {
    const { calls } = show(listed({}));
    await lookUp(url);
    const notice = await screen.findByText('Already in the catalog with this SKU:');
    expect(within(notice).getByRole('link', { name: 'Old wheel' }).getAttribute('href')).toBe('/parts/p1');
    expect(calls.find((c) => c.path === '/supplier-parts')!.query.get('sku')).toBe('W-5');
  });

  it('does not take the SKU of another store for this product', async () => {
    const { calls } = show(listed({ companyId: 'c9', url: 'https://other.example/w5' }));
    await lookUp(url);
    await supplierGroup();
    await waitFor(() => expect(calls.some((c) => c.path === '/supplier-parts')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText(/Already in the catalog/)).toBeNull();
  });
});
