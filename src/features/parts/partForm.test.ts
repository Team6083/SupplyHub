import { describe, expect, it } from 'vitest';
import type { Part } from '../../api/partbook/generated/model';
import { createBody, partField, partSchema, partValues, patchBody } from './partForm';

const part = {
  id: 'p1', version: 4, name: 'M3 screw', description: 'Pan head', categoryId: 'c1', unit: null, trackingMode: 'quantity',
  isTemplate: false, variantOfId: null, isVirtual: false, isPurchaseable: true, isAssembly: false, status: 'active',
} as Part;

describe('patchBody', () => {
  it('sends nothing when nothing changed', () => {
    expect(patchBody(part, partValues(part))).toEqual({});
  });
  it('sends only the changed fields and clears with null, never status or parameters', () => {
    const v = { ...partValues(part), name: ' M4 screw ', description: ' ', unit: 'mm', isVirtual: true, categoryId: 'c2' };
    const patch = patchBody(part, v);
    expect(patch).toEqual({ name: 'M4 screw', description: null, unit: 'mm', isVirtual: true, categoryId: 'c2' });
    expect(patch).not.toHaveProperty('status');
    expect(patch).not.toHaveProperty('parameters');
  });
  it('clears the unit with null', () => {
    expect(patchBody({ ...part, unit: 'mm' }, { ...partValues(part), unit: '' })).toEqual({ unit: null });
  });
  it('never sends the category of a variant', () => {
    const variant = { ...part, variantOfId: 't1' } as Part;
    expect(patchBody(variant, { ...partValues(variant), categoryId: 'c9' })).toEqual({});
  });
});

describe('createBody', () => {
  it('uses partbook defaults and leaves empty optional fields out', () => {
    const v = { ...partValues(null), name: ' Bolt ', categoryId: 'c1' };
    expect(createBody(v)).toEqual({
      name: 'Bolt', categoryId: 'c1', unit: null, trackingMode: 'quantity',
      isTemplate: false, isVirtual: false, isPurchaseable: true, isAssembly: false,
    });
  });
  it('carries the variant link, and the description', () => {
    const v = { ...partValues(null), name: 'Bolt', categoryId: 'c1', description: 'x' };
    const body = createBody(v, 'tpl');
    expect(body).toMatchObject({ description: 'x', variantOfId: 'tpl' });
  });
});

describe('field mapping', () => {
  it('maps server paths to form fields', () => {
    expect(partField('name')).toBe('name');
    expect(partField('categoryId')).toBe('categoryId');
    expect(partField('parameters[0].value')).toBeUndefined();
  });
});

describe('partSchema', () => {
  it('requires a name and a category', () => {
    const r = partSchema.safeParse(partValues(null));
    expect(r.success).toBe(false);
  });
});
