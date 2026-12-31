import { describe, expect, it } from 'vitest';
import { compact, isSame, offerFor, planFill, storeFilled, type Field, type Fields, type Origins, type Sources } from './fillRule';

const blank: Fields = { name: '', vendor: { id: '', name: '' }, sku: '', productUrl: '', price: { amount: '', currency: 'TWD' }, gtin: '', unitsPerPack: '' };
const catalog = { name: 'M3 screw', vendor: { id: 'v1', name: 'Acme' }, sku: 'A-100', productUrl: 'https://acme.example/a100' };
const store = {
  name: 'Store M3', vendor: { id: 'other', name: 'Other Shop' }, sku: 'B-200', productUrl: 'https://other.example/b200', price: { amount: '8', currency: 'TWD' },
};

const by = (origins: Origins) => Object.fromEntries(Object.entries(origins).map(([field, origin]) => [field, origin?.by]));

/** The form after a plan, as the hook writes it. */
function run(current: Fields, sources: Sources, { touched = [], origins = {}, fresh, search }: { touched?: Field[]; origins?: Origins; fresh?: boolean; search?: Field } = {}) {
  const plan = planFill({ current, sources, touched: new Set(touched), origins, fresh, search });
  const written = Object.fromEntries(plan.writes.map((w) => [w.field, w.value ?? blank[w.field]]));
  return { values: { ...current, ...written } as Fields, origins: plan.origins, writes: plan.writes };
}

describe('planFill', () => {
  it("fills every untouched field from the store before the catalog", () => {
    const { values, origins } = run(blank, { catalog, store });
    expect(values).toEqual({ ...blank, ...store });
    expect(by(origins)).toEqual({ name: 'store', vendor: 'store', sku: 'store', productUrl: 'store', price: 'store' });
  });

  it("keeps the catalog's vendor over an unlisted one, unless the store is another", () => {
    const vendorOf = (productUrl: string, over = {}) => run(blank, { catalog: { ...catalog, ...over }, store: { ...store, productUrl } }).values.vendor;
    expect(vendorOf('https://www.acme.example/x')).toEqual(catalog.vendor);
    expect(vendorOf('https://other.example/x', { productUrl: undefined })).toEqual(catalog.vendor);
    expect(vendorOf('https://other.example/x')).toEqual(store.vendor);
  });

  it("keeps an address that the store has without its query", () => {
    const productUrl = 'https://acme.example/a100?variant=2';
    const { values, origins } = run({ ...blank, productUrl }, { catalog: { productUrl }, store: { productUrl: catalog.productUrl } }, { origins: { productUrl: { by: 'catalog', value: productUrl } } });
    expect(values.productUrl).toBe(productUrl);
    expect(storeFilled(values, origins)).toEqual([]);
  });

  it('takes the only source that has a value', () => {
    expect(run(blank, { catalog }).values).toEqual({ ...blank, ...catalog });
    expect(run(blank, { store }).values).toEqual({ ...blank, ...store });
  });

  it('never changes a touched field, but fills one that is empty', () => {
    const current = { ...blank, name: 'Mine', price: { amount: '3', currency: 'TWD' } };
    const { values } = run(current, { catalog, store }, { touched: ['name', 'price', 'sku'] });
    expect(values).toMatchObject({ name: 'Mine', price: { amount: '3', currency: 'TWD' }, sku: 'B-200' });
  });

  it('treats what was only looked up as untouched', () => {
    const current = { ...blank, sku: 'screw', name: 'Mine' };
    expect(run(current, { store }, { touched: ['sku', 'name'], search: 'sku' }).values).toMatchObject({ sku: 'B-200', name: 'Mine' });
  });

  it("writes the source's spelling over an untouched query", () => {
    expect(run({ ...blank, sku: 'a-100' }, { catalog }, { origins: { sku: { by: 'query', value: 'a-100' } } }).values.sku).toBe('A-100');
  });

  it('on another product, replaces or clears what a run had filled and keeps the rest', () => {
    const first = run(blank, { catalog, store });
    const next = run(first.values, { store: { name: 'Washer' } }, { origins: first.origins, touched: ['sku'], fresh: true });
    expect(next.values).toEqual({ ...blank, name: 'Washer', sku: 'B-200' });
    expect(by(next.origins)).toEqual({ name: 'store', sku: 'store' });
  });

  it('clears nothing that no run filled, nor what is being looked up', () => {
    const current = { ...blank, sku: 'X', productUrl: 'https://acme.example/x' };
    expect(run(current, {}, { origins: { productUrl: { by: 'query', value: current.productUrl } }, fresh: true, search: 'productUrl' }).writes).toEqual([]);
  });

  it('leaves what a run filled when the same product has nothing for it now', () => {
    const first = run(blank, { store });
    expect(run(first.values, { store: {} }, { origins: first.origins }).writes).toEqual([]);
  });
});

describe('offerFor', () => {
  it('offers the first source that differs, so that the user can switch back and forth', () => {
    const sources = { catalog, store };
    expect(offerFor('name', 'Mine', sources)).toEqual({ field: 'name', source: 'store', value: 'Store M3' });
    expect(offerFor('name', 'Store M3', sources)).toEqual({ field: 'name', source: 'catalog', value: 'M3 screw' });
    expect(offerFor('sku', 'Mine', sources)).toEqual({ field: 'sku', source: 'store', value: 'B-200' });
    expect(offerFor('sku', 'B-200', sources)).toEqual({ field: 'sku', source: 'catalog', value: 'A-100' });
    expect(offerFor('name', 'Mine', {})).toBeNull();
  });

  it("does not offer the store's vendor when both addresses are of one host", () => {
    const sources = { catalog, store: { ...store, productUrl: 'https://www.acme.example/other' } };
    expect(offerFor('vendor', catalog.vendor, sources)).toBeNull();
    expect(offerFor('vendor', catalog.vendor, { catalog, store })?.source).toBe('store');
  });

  it.each<[Field, Fields[Field], Fields[Field]]>([
    ['name', ' M3 screw ', 'M3 screw'],
    ['sku', ' a-100 ', 'A-100'],
    ['productUrl', 'http://www.acme.example/a100/?ref=1#top', 'https://acme.example/a100'],
    ['price', { amount: '8.00', currency: 'TWD' }, { amount: '8', currency: 'TWD' }],
    ['vendor', { id: 'v1', name: 'Acme' }, { id: 'v1', name: 'Acme Ltd' }],
    ['vendor', { id: 'other', name: 'ACME' }, { id: 'v1', name: 'Acme' }],
  ])('sees no difference in the %s %j and %j', (field, a, b) => {
    expect(isSame(field, a, b)).toBe(true);
  });

  it('sees a difference in the currency, and between an empty price and zero', () => {
    expect(isSame('price', { amount: '8', currency: 'TWD' }, { amount: '8', currency: 'USD' })).toBe(false);
    expect(isSame('price', { amount: '', currency: 'TWD' }, { amount: '0', currency: 'TWD' })).toBe(false);
  });
});

describe('storeFilled', () => {
  it("counts the fields whose value is the store's, by the store", () => {
    const first = run(blank, { catalog, store });
    expect(storeFilled(first.values, first.origins)).toEqual(['name', 'vendor', 'sku', 'productUrl', 'price']);
    // Changed since, by something that is not an edit of the price: the vendor's currency.
    expect(storeFilled({ ...first.values, price: { amount: '8', currency: 'USD' } }, first.origins)).toEqual(['name', 'vendor', 'sku', 'productUrl']);
  });

  it('does not count what was looked up and came back the same', () => {
    const first = run({ ...blank, sku: 'B-200' }, { store }, { origins: { sku: { by: 'query', value: 'B-200' } } });
    expect(storeFilled(first.values, first.origins)).not.toContain('sku');
  });
});

describe('compact', () => {
  it('keeps only what is there, trimmed', () => {
    expect(compact({ name: ' M3 ', sku: ' ', vendor: { id: 'other', name: '' }, price: undefined })).toEqual({ name: 'M3' });
  });
});
