import { describe, expect, it } from 'vitest';
import type { ParameterTemplate, Part } from '../../api/partbook/generated/model';
import { createBody, parameterBodies, parameterOfField, partField, partSchema, partValues, patchBody } from './partForm';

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
    expect(createBody(v, [])).toEqual({
      name: 'Bolt', categoryId: 'c1', unit: null, trackingMode: 'quantity',
      isTemplate: false, isVirtual: false, isPurchaseable: true, isAssembly: false,
    });
  });
  it('carries the variant link, the description and the parameters', () => {
    const v = { ...partValues(null), name: 'Bolt', categoryId: 'c1', description: 'x' };
    const body = createBody(v, [{ templateId: 't', value: '5', unit: 'mm' }], 'tpl');
    expect(body).toMatchObject({ description: 'x', variantOfId: 'tpl', parameters: [{ templateId: 't', value: '5', unit: 'mm' }] });
  });
});

describe('parameterBodies', () => {
  const tpl = (id: string, type: ParameterTemplate['type'], unit: string | null) => ({ id, type, unit, choices: [] }) as unknown as ParameterTemplate;
  const templates = [tpl('n1', 'number', 'mm'), tpl('n2', 'number', null), tpl('t1', 'text', null), tpl('b1', 'boolean', null)];
  it('sends only typed values, a number with its unit (the template\'s when none is picked)', () => {
    expect(
      parameterBodies(templates, {
        n1: { value: ' 1/2 ', unit: 'in' },
        n2: { value: '7', unit: 'ignored' },
        t1: { value: '   ', unit: '' },
        b1: { value: 'true', unit: '' },
      }),
    ).toEqual([
      { templateId: 'n1', value: '1/2', unit: 'in' },
      { templateId: 'n2', value: '7' },
      { templateId: 'b1', value: 'true' },
    ]);
    expect(parameterBodies(templates, { n1: { value: '3', unit: '' } })).toEqual([{ templateId: 'n1', value: '3', unit: 'mm' }]);
  });
});

describe('field mapping', () => {
  it('maps server paths to form fields', () => {
    expect(partField('name')).toBe('name');
    expect(partField('categoryId')).toBe('categoryId');
    expect(partField('parameters[0].value')).toBeUndefined();
  });
  it('maps a parameter error to the template that was sent at that index', () => {
    const sent = [{ templateId: 'a', value: '1' }, { templateId: 'b', value: '2' }];
    expect(parameterOfField('parameters[1].value', sent)).toBe('b');
    expect(parameterOfField('name', sent)).toBeUndefined();
  });
});

describe('partSchema', () => {
  it('requires a name and a category', () => {
    const r = partSchema.safeParse(partValues(null));
    expect(r.success).toBe(false);
  });
});
