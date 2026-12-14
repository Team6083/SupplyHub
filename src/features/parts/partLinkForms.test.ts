import { describe, expect, it } from 'vitest';
import type { ManufacturerPart, SupplierPart } from '../../api/partbook/generated/model';
import {
  manufacturerPartCreateBody, manufacturerPartField, manufacturerPartPatchBody, manufacturerPartSchema, manufacturerPartValues,
  supplierPartCreateBody, supplierPartField, supplierPartPatchBody, supplierPartSchema, supplierPartValues,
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
