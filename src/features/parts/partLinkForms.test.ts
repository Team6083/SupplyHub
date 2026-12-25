import { describe, expect, it } from 'vitest';
import type { ManufacturerPart, SupplierPart } from '../../api/partbook/generated/model';
import {
  manufacturerPartCreateBody, manufacturerPartField, manufacturerPartPatchBody, manufacturerPartSchema, manufacturerPartValues, pairedSupplierPartField,
  supplierPartCreateBody, supplierPartField, supplierPartPrefill, supplierPartPatchBody, supplierPartSchema, supplierPartValues,
} from './partLinkForms';

const mpart = { id: 'm1', version: 2, partId: 'p1', companyId: 'c1', mpn: 'X-1', url: 'https://example.org/x', description: '', status: 'active' } as ManufacturerPart;
const spart = {
  id: 's1', version: 5, partId: 'p1', companyId: 'c2', manufacturerPartId: 'm1', sku: 'S-9', url: null, packQuantity: '100', packUnit: null, description: 'bag', status: 'active',
} as SupplierPart;

describe('manufacturer part', () => {
  it('creates with a null url when none is typed', () => {
    expect(manufacturerPartCreateBody({ ...manufacturerPartValues(null), companyId: 'c1', mpn: ' X-1 ' })).toEqual({ companyId: 'c1', mpn: 'X-1', url: null });
  });
  it('patches only what changed and clears with null', () => {
    expect(manufacturerPartPatchBody(mpart, manufacturerPartValues(mpart))).toEqual({});
    expect(manufacturerPartPatchBody(mpart, { ...manufacturerPartValues(mpart), mpn: 'X-2', url: '' })).toEqual({ mpn: 'X-2', url: null });
  });
  it('takes the supplier part along, without its company and manufacturer part', () => {
    const supplier = { ...supplierPartValues(null), companyId: 'c1', sku: ' X-1 ' };
    expect(manufacturerPartCreateBody({ ...manufacturerPartValues(null), companyId: 'c1', mpn: 'X-1' }, supplier)).toEqual({
      companyId: 'c1', mpn: 'X-1', url: null, supplierPart: { sku: 'X-1', url: null, packQuantity: '1', packUnit: null },
    });
    expect(pairedSupplierPartField('supplierPart.packUnit')).toBe('packUnit');
    expect(pairedSupplierPartField('sku')).toBeUndefined();
  });
  it('validates the url and requires company and mpn', () => {
    const ok = (v: object) => manufacturerPartSchema.safeParse({ ...manufacturerPartValues(null), companyId: 'c', mpn: 'm', ...v }).success;
    expect(ok({})).toBe(true);
    expect(ok({ url: 'javascript:alert(1)' })).toBe(false);
    expect(ok({ mpn: ' ' })).toBe(false);
    expect(ok({ companyId: '' })).toBe(false);
  });
  it('maps field paths', () => {
    expect(manufacturerPartField('mpn')).toBe('mpn');
    expect(manufacturerPartField('partId')).toBeUndefined();
  });
});

describe('supplier part', () => {
  it('defaults the pack to 1 in the part\'s unit', () => {
    expect(supplierPartValues(null)).toMatchObject({ packQuantity: '1', packUnit: '', manufacturerPartId: '' });
  });
  it('needs an sku or a url, and a pack quantity above zero', () => {
    const parse = (v: object) => supplierPartSchema.safeParse({ ...supplierPartValues(null), companyId: 'c', ...v });
    expect(parse({}).success).toBe(false);
    expect(parse({ sku: 'A' }).success).toBe(true);
    expect(parse({ url: 'https://example.org/p' }).success).toBe(true);
    expect(parse({ sku: 'A', packQuantity: '0' }).success).toBe(false);
    expect(parse({ sku: 'A', packQuantity: '1/2' }).success).toBe(true);
    expect(parse({ sku: 'A', packQuantity: '1e3' }).success).toBe(false);
  });
  it('creates with nulls for what is empty', () => {
    expect(supplierPartCreateBody({ ...supplierPartValues(null), companyId: 'c2', sku: 'S-9' })).toEqual({
      companyId: 'c2', manufacturerPartId: null, sku: 'S-9', url: null, packQuantity: '1', packUnit: null,
    });
  });
  it('patches only what changed', () => {
    expect(supplierPartPatchBody(spart, supplierPartValues(spart))).toEqual({});
    expect(supplierPartPatchBody(spart, { ...supplierPartValues(spart), manufacturerPartId: '', packQuantity: '50', packUnit: 'pcs', description: '' })).toEqual({
      manufacturerPartId: null, packQuantity: '50', packUnit: 'pcs', description: null,
    });
  });
  it('maps field paths', () => {
    expect(supplierPartField('sku')).toBe('sku');
    expect(supplierPartField('packUnit')).toBe('packUnit');
    expect(supplierPartField('partId')).toBeUndefined();
  });
});

describe('supplierPartPrefill', () => {
  const m = { id: 'm1', companyId: 'k1', mpn: 'AF-M3', url: 'https://x.example.org/m3', description: 'Pan head' } as ManufacturerPart;
  it('takes the company, MPN as SKU, URL and description from the manufacturer part, leaving pack fields at their defaults', () => {
    const v = supplierPartValues(null, supplierPartPrefill(m, true));
    expect(v).toMatchObject({ companyId: 'k1', manufacturerPartId: 'm1', sku: 'AF-M3', url: 'https://x.example.org/m3', description: 'Pan head', packQuantity: '1', packUnit: '' });
  });
  it('leaves the company to choose when it is not a supplier, and ignores a prefill when editing a row', () => {
    expect(supplierPartValues(null, supplierPartPrefill(m, false)).companyId).toBe('');
    expect(supplierPartValues({ ...spart, sku: 'S1' } as SupplierPart, supplierPartPrefill(m, true)).sku).toBe('S1');
  });
});

describe('barcode of a supplier part', () => {
  const parse = (v: object) => supplierPartSchema.safeParse({ ...supplierPartValues(null), companyId: 'c', sku: 'A', ...v });
  it('is optional and compacted by validation', () => {
    expect(parse({}).data?.gtin).toBe('');
    expect(parse({ gtin: ' 0 12345 67890 5 ' }).data?.gtin).toBe('012345678905');
  });
  it('is reported together with the other problems of the form', () => {
    const issues = parse({ sku: '', gtin: '123' }).error?.issues.map((i) => i.path[0]);
    expect(issues).toEqual(['gtin', 'sku']);
  });
  it('is not enough without an sku or a link, and is not prefilled', () => {
    expect(parse({ sku: '', gtin: '96385074' }).success).toBe(false);
    expect(supplierPartPrefill(mpart, true)).not.toHaveProperty('gtin');
  });
  it('maps the server field paths', () => {
    expect(supplierPartField('gtin')).toBe('gtin');
    expect(pairedSupplierPartField('supplierPart.gtin')).toBe('gtin');
  });
});
