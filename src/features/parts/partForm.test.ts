import { describe, expect, it } from 'vitest';
import type { ParameterTemplate, Part } from '../../api/partbook/generated/model';
import { createBody, parameterField, partField, partSchema, partValues, patchBody } from './partForm';

const part = {
  id: 'p1', version: 4, name: 'M3 screw', description: 'Pan head', categoryId: 'c1', unit: null, trackingMode: 'quantity',
  isTemplate: false, variantOfId: null, variantParameters: [] as string[], isVirtual: false, isPurchaseable: true, isAssembly: false, status: 'active',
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
  it('empties the list of what variants fill in with the patch that stops the part being a template', () => {
    const template = { ...part, isTemplate: true, variantParameters: ['len'] } as Part;
    expect(patchBody(template, { ...partValues(template), isTemplate: false })).toEqual({ isTemplate: false, variantParameters: [] });
    expect(patchBody(template, { ...partValues(template), name: 'x' })).toEqual({ name: 'x' });
    const empty = { ...template, variantParameters: [] };
    expect(patchBody(empty, { ...partValues(empty), isTemplate: false })).toEqual({ isTemplate: false });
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

describe('createBody parameters', () => {
  const v = { ...partValues(null), name: 'Bolt', categoryId: 'c1' };
  const template = (id: string, type: string, unit: string | null) => ({ id, type, unit }) as ParameterTemplate;
  const length = template('len', 'number', 'mm');
  const material = template('mat', 'text', null);
  it('sends the filled ones trimmed, with a unit for numbers that have one', () => {
    expect(createBody(v, 'tpl', [
      { template: length, input: { value: ' 6 ', unit: '' } },
      { template: template('dia', 'number', 'mm'), input: { value: '1/4', unit: 'in' } },
      { template: material, input: { value: 'Steel', unit: '' } },
      { template: template('count', 'number', null), input: { value: '2', unit: '' } },
    ]).parameters).toEqual([
      { templateId: 'len', value: '6', unit: 'mm' }, { templateId: 'dia', value: '1/4', unit: 'in' },
      { templateId: 'mat', value: 'Steel' }, { templateId: 'count', value: '2' },
    ]);
  });
  it('leaves empty ones out, and the key when nothing is filled in', () => {
    const body = createBody(v, 'tpl', [{ template: length, input: { value: ' ', unit: 'in' } }, { template: material, input: undefined }]);
    expect(body).not.toHaveProperty('parameters');
  });
});

describe('field mapping', () => {
  it('maps a parameter path to the template sent at that place', () => {
    const sent = [{ templateId: 'a', value: '1' }, { templateId: 'b', value: '2' }];
    expect(parameterField('parameters[1].value', sent)).toBe('b');
    expect(parameterField('parameters[0]', sent)).toBe('a');
    expect(parameterField('parameters[2].value', sent)).toBeUndefined();
    expect(parameterField('parameters[0].templateId', sent)).toBeUndefined();
    expect(parameterField('name', sent)).toBeUndefined();
  });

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

describe('part images', () => {
  const url = 'https://images.example.org/screw.png';
  const own = { ...part, images: [{ url, alt: 'Pan head' }] } as Part;
  const fresh = { ...partValues(null), name: 'Bolt', categoryId: 'c1' };

  it('sends an image on create only when there is a link, with a null alt when none is typed', () => {
    expect(createBody(fresh)).not.toHaveProperty('images');
    expect(createBody({ ...fresh, imageAlt: 'left over' })).not.toHaveProperty('images');
    expect(createBody({ ...fresh, imageUrl: ` ${url} ` }).images).toEqual([{ url, alt: null }]);
    expect(createBody({ ...fresh, imageUrl: url, imageAlt: ' Pan head ' }).images).toEqual([{ url, alt: 'Pan head' }]);
  });

  it('sends nothing when the image is unchanged, also from a server without the field', () => {
    expect(patchBody(own, partValues(own))).toEqual({});
    expect(patchBody(part, partValues(part))).toEqual({});
  });

  it('replaces the list on a change and empties it when the link is cleared, alt and all', () => {
    expect(patchBody(own, { ...partValues(own), imageAlt: '' })).toEqual({ images: [{ url, alt: null }] });
    expect(patchBody(own, { ...partValues(own), imageUrl: `${url}?2` })).toEqual({ images: [{ url: `${url}?2`, alt: 'Pan head' }] });
    expect(patchBody(own, { ...partValues(own), imageUrl: '' })).toEqual({ images: [] });
  });

  it('never writes an inherited image as the variant\'s own', () => {
    const variant = { ...part, variantOfId: 't1', images: [], effectiveImages: [{ url, alt: null, source: 'template' }] } as Part;
    expect(partValues(variant)).toMatchObject({ imageUrl: '', imageAlt: '' });
    expect(patchBody(variant, partValues(variant))).toEqual({});
  });

  it.each(['', '  ', url, ` ${url} `])('accepts the link %j', (imageUrl) => {
    expect(partSchema.safeParse({ ...fresh, imageUrl }).success).toBe(true);
  });

  it.each([
    'http://images.example.org/a.png', 'images.example.org/a.png', 'https:a.png', 'javascript:alert(1)',
    'https://images.example.org/a b.png', `https://images.example.org/${'a'.repeat(2048)}`,
  ])('refuses the link %s', (imageUrl) => {
    expect(partSchema.safeParse({ ...fresh, imageUrl }).success).toBe(false);
  });

  it('maps server paths to the image fields', () => {
    expect(partField('images')).toBe('imageUrl');
    expect(partField('images[0]')).toBe('imageUrl');
    expect(partField('images[0].url')).toBe('imageUrl');
    expect(partField('images[0].alt')).toBe('imageAlt');
  });
});
