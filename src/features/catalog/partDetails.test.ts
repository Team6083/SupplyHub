import { describe, expect, it } from 'vitest';
import type { SupplierPart } from '../../api/partbook/generated/model';
import { catalogProduct, exactOffers, packSize, unitsPerPack } from './partDetails';

const supplierPart = (over: Partial<SupplierPart> = {}) =>
  ({ id: 's1', companyId: 'c1', sku: 'A-100', url: 'https://acme.example.org/a100', gtin: '4006381333931', packQuantity: '1', packUnit: null, ...over }) as SupplierPart;
const offer = (over: Partial<SupplierPart> = {}) => ({ supplierPart: supplierPart(over), companyName: 'Acme' });
const vendor = { id: 'v1', active: true, partbookCompanyId: 'c1' };

describe('catalogProduct', () => {
  it('names the active vendor of the company', () => {
    expect(catalogProduct('Screw', offer(), [vendor])).toEqual({ name: 'Screw', vendorId: 'v1', vendorName: '', sku: 'A-100', url: 'https://acme.example.org/a100' });
  });

  it('gives the company name when the company has no active vendor', () => {
    for (const vendors of [[], [{ ...vendor, active: false }], [{ ...vendor, partbookCompanyId: 'c2' }]]) {
      expect(catalogProduct('Screw', offer(), vendors)).toMatchObject({ vendorId: null, vendorName: 'Acme' });
    }
  });

  it('gives only the name without a supplier part, and empty text for what a supplier part lacks', () => {
    expect(catalogProduct('Screw', undefined, [vendor])).toEqual({ name: 'Screw', vendorId: null, vendorName: '', sku: '', url: '' });
    expect(catalogProduct('Screw', offer({ sku: null, url: null }), [vendor])).toMatchObject({ sku: '', url: '' });
  });
});

describe('packSize', () => {
  it('is null for single units and keeps other quantities as written', () => {
    expect(packSize(supplierPart(), 'm')).toBeNull();
    expect(packSize(supplierPart({ packQuantity: '1.0' }), null)).toBeNull();
    expect(packSize(supplierPart({ packQuantity: '100' }), null)).toBe('100');
    expect(packSize(supplierPart({ packQuantity: '5' }), 'm')).toBe('5 m');
    expect(packSize(supplierPart({ packQuantity: '1/2', packUnit: 'kg' }), 'g')).toBe('1/2 kg');
  });
});

describe('unitsPerPack', () => {
  it("is a whole number above 1 in the part's own unit", () => {
    const of = (packQuantity: string, packUnit: string | null = null, partUnit: string | null = null) => unitsPerPack(supplierPart({ packQuantity, packUnit }), partUnit);
    expect(of('100')).toBe('100');
    expect(of('30.0')).toBe('30');
    expect(of('5', 'm', 'm')).toBe('5');
    expect(of('5', null, 'm')).toBe('5');
    expect([of('1'), of('1.0'), of('0'), of('2.5'), of('1/2'), of('1 1/2'), of('1000001')]).toEqual([null, null, null, null, null, null, null]);
    expect([of('5', 'cm', 'm'), of('5', 'kg')]).toEqual([null, null]);
  });
});

describe('exactOffers', () => {
  it('matches a whole SKU in any case, or a barcode in any of its lengths', () => {
    const offers = [offer(), offer({ sku: 'B-200', gtin: null })];
    expect(exactOffers(offers, 'a-100')).toEqual([offers[0]]);
    expect(exactOffers(offers, '04006381333931')).toEqual([offers[0]]);
    expect(exactOffers(offers, 'A-10')).toEqual([]);
  });
});
