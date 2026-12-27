import { ApiError } from '@team6083/ui';
import { describe, expect, it, vi } from 'vitest';
import { lookupSupplierPart, type LookupResult } from './productLookup';

const url = 'https://www.acme.example/a100';
const answer = (over: Partial<LookupResult> = {}): LookupResult => ({
  name: 'Wheel', vendorId: null, vendorName: '', sku: 'A-100', unitPrice: { amount: '8', currency: 'TWD' }, url: 'https://acme.example/a100', inStock: null, fetchedAt: null, stale: false, ...over,
});

/** A lookup that gives one answer per request, in order; an Error is thrown. */
function api(...answers: (LookupResult | Error)[]) {
  const get = vi.fn(async (_path: string, _options: { query: { q: string } }) => {
    const next = answers.shift();
    if (!next || next instanceof Error) throw next ?? new Error('not asked for');
    return next;
  });
  return {
    client: { get } as unknown as Parameters<typeof lookupSupplierPart>[0],
    asked: () => get.mock.calls.map(([, options]) => options.query.q),
  };
}
const failure = (status: number, code: string) => new ApiError(status, code, '', {});

describe('lookupSupplierPart', () => {
  it('asks by the SKU first, ignoring its case, its spaces and a leading www.', async () => {
    const found = answer({ sku: 'a-100' });
    const { client, asked } = api(found);
    expect(await lookupSupplierPart(client, { sku: ' A-100 ', url })).toBe(found);
    expect(asked()).toEqual(['A-100']);
  });

  it.each([
    ['nothing is found by the SKU', failure(404, 'lookup_not_found')],
    ['the answer is for another SKU', answer({ sku: 'B-200' })],
    ['the answer is from another store', answer({ url: 'https://other.example/a100' })],
  ])('asks by the URL when %s', async (_name, first) => {
    const byUrl = answer({ name: 'By address' });
    const { client, asked } = api(first, byUrl);
    expect(await lookupSupplierPart(client, { sku: 'A-100', url })).toBe(byUrl);
    expect(asked()).toEqual(['A-100', url]);
  });

  it.each([[429, 'rate_limited'], [503, 'upstream_unavailable'], [504, 'upstream_timeout']])('does not ask again after a %i', async (status, code) => {
    const { client, asked } = api(failure(status, code));
    expect(await lookupSupplierPart(client, { sku: 'A-100', url })).toBeNull();
    expect(asked()).toEqual(['A-100']);
  });

  it('asks by the URL when there is no SKU', async () => {
    const found = answer();
    const { client, asked } = api(found);
    expect(await lookupSupplierPart(client, { sku: null, url })).toBe(found);
    expect(asked()).toEqual([url]);
  });

  it('gives nothing for another SKU when there is no URL, and asks nothing without both', async () => {
    const { client, asked } = api(answer({ sku: 'B-200' }));
    expect(await lookupSupplierPart(client, { sku: 'A-100', url: null })).toBeNull();
    expect(await lookupSupplierPart(client, { sku: null, url: null })).toBeNull();
    expect(asked()).toEqual(['A-100']);
  });
});
