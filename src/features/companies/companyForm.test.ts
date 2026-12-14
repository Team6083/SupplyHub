import { describe, expect, it } from 'vitest';
import type { Company } from '../../api/partbook/generated/model';
import { companyField, companySchema, companyValues, createBody, patchBody } from './companyForm';

const company = {
  id: 'c1', version: 3, name: 'Acme', website: 'https://acme.example.org', description: '', aliases: ['ACME Inc'],
  defaultCurrency: 'USD', isSupplier: true, isManufacturer: false,
} as Company;

describe('patchBody', () => {
  it('sends nothing when nothing changed', () => {
    expect(patchBody(company, companyValues(company))).toEqual({});
  });
  it('sends only the changed fields, clearing with null', () => {
    const v = { ...companyValues(company), website: ' ', currency: '', roles: ['supplier' as const, 'manufacturer' as const], aliases: 'ACME Inc\n Acme Corp ' };
    expect(patchBody(company, v)).toEqual({ website: null, defaultCurrency: null, isManufacturer: true, aliases: ['ACME Inc', 'Acme Corp'] });
  });
});

describe('createBody', () => {
  it('trims, drops blank aliases and turns an empty website and currency into null', () => {
    const v = { ...companyValues(null), name: ' Acme ', aliases: 'A\n\n B ', website: ' ', currency: '' };
    expect(createBody(v)).toEqual({ name: 'Acme', aliases: ['A', 'B'], website: null, description: '', defaultCurrency: null, isSupplier: true, isManufacturer: false });
  });
});

describe('companySchema currency', () => {
  const ok = (currency: string) => companySchema.safeParse({ ...companyValues(null), name: 'A', currency }).success;
  it('accepts three uppercase letters or nothing', () => {
    expect(ok('TWD')).toBe(true);
    expect(ok('')).toBe(true);
  });
  it.each(['twd', 'US', 'USDD', 'U$D', 'US1'])('rejects %s', (c) => expect(ok(c)).toBe(false));
});

describe('companyField', () => {
  it('maps the API paths to form fields', () => {
    expect(companyField('name')).toBe('name');
    expect(companyField('aliases[2]')).toBe('aliases');
    expect(companyField('defaultCurrency')).toBe('currency');
    expect(companyField('isManufacturer')).toBe('roles');
    expect(companyField('unknown')).toBeUndefined();
  });
});
