import { describe, expect, it } from 'vitest';
import { activeFilterCount, emptyFilters, parseFilters, toListParams, toSearchParams, withCategory, type PartFilters } from './partFilters';

const T1 = '0123456789abcdef01234567';
const T2 = 'abcdefabcdefabcdefabcdef';
const parse = (qs: string) => parseFilters(new URLSearchParams(qs));

describe('parseFilters', () => {
  it('gives the defaults for an empty query string', () => {
    expect(parse('')).toEqual(emptyFilters);
  });
  it('reads every filter by the API name', () => {
    const f = parse(
      `q=screw&categoryId=${T1}&includeSubcategories=false&status=all&isTemplate=true&isVirtual=false&isPurchaseable=true` +
        `&trackingMode=packaged&missingParameters=true&sort=param.${T2}&param.${T1}=1/2 in&param.${T2}.min=2 mm&param.${T2}.max=5 mm`,
    );
    expect(f).toEqual<PartFilters>({
      q: 'screw',
      categoryId: T1,
      includeSubcategories: false,
      status: 'all',
      isTemplate: 'true',
      isVirtual: 'false',
      isPurchaseable: 'true',
      trackingMode: 'packaged',
      missingParameters: 'true',
      variantOf: '',
      separateVariants: false,
      sort: `param.${T2}`,
      params: { [T1]: { eq: '1/2 in' }, [T2]: { min: '2 mm', max: '5 mm' } },
    });
  });
  it('ignores values that are not valid for their filter', () => {
    const f = parse(`categoryId=nope&status=weird&isTemplate=maybe&trackingMode=x&sort=-name&param.zz=1&param.${T1}=%20`);
    expect(f).toEqual(emptyFilters);
  });
  it('accepts the other sort orders', () => {
    expect(parse('sort=-updatedAt').sort).toBe('-updatedAt');
    expect(parse('sort=name').sort).toBe('name');
  });
});

describe('toSearchParams', () => {
  it('leaves filters at their defaults out of the URL', () => {
    expect(toSearchParams(emptyFilters).toString()).toBe('');
    expect(toSearchParams({ ...emptyFilters, includeSubcategories: false }).toString()).toBe('');
  });
  it('writes the set filters in a fixed order and trims the text', () => {
    const f: PartFilters = { ...emptyFilters, q: ' m3 ', categoryId: T1, status: 'inactive', params: { [T1]: { eq: '1/2 in' } } };
    expect(toSearchParams(f).toString()).toBe(`q=m3&categoryId=${T1}&status=inactive&param.${T1}=1%2F2+in`);
  });
  it('round-trips through parseFilters', () => {
    const f: PartFilters = {
      q: 'bolt',
      categoryId: T1,
      includeSubcategories: false,
      status: 'all',
      isTemplate: 'false',
      isVirtual: 'true',
      isPurchaseable: 'false',
      trackingMode: 'serialized',
      missingParameters: 'false',
      variantOf: '',
      separateVariants: true,
      sort: '-updatedAt',
      params: { [T1]: { min: '1 1/4 in', max: '2 in' }, [T2]: { eq: 'Zinc' } },
    };
    expect(parseFilters(toSearchParams(f))).toEqual(f);
  });
});

describe('toListParams', () => {
  it('sends only what is set, with the API names', () => {
    expect(toListParams(emptyFilters)).toEqual({ groupVariants: true, sort: 'name' });
    const f: PartFilters = {
      ...emptyFilters,
      q: 'x',
      categoryId: T1,
      includeSubcategories: false,
      status: 'all',
      isTemplate: 'true',
      isPurchaseable: 'false',
      sort: `param.${T1}`,
      params: { [T1]: { eq: '1/2 in' }, [T2]: { min: '1', max: '3' } },
    };
    const params = Object.fromEntries(Object.entries(toListParams(f)).filter(([, v]) => v !== undefined));
    expect(params).toEqual({
      q: 'x',
      categoryId: T1,
      includeSubcategories: false,
      status: 'all',
      isTemplate: true,
      isPurchaseable: false,
      groupVariants: true,
      sort: `param.${T1}`,
      [`param.${T1}`]: '1/2 in',
      [`param.${T2}.min`]: '1',
      [`param.${T2}.max`]: '3',
    });
  });
  it('asks for the order by name with a search text, which the server would order by relevance', () => {
    expect(toListParams({ ...emptyFilters, q: 'screw' })).toMatchObject({ q: 'screw', sort: 'name' });
    // The URL still leaves the default out.
    expect(toSearchParams({ ...emptyFilters, q: 'screw' }).toString()).toBe('q=screw');
  });
  it('does not send includeSubcategories without a category', () => {
    expect(toListParams({ ...emptyFilters, includeSubcategories: false }).includeSubcategories).toBeUndefined();
  });
});

describe('withCategory and activeFilterCount', () => {
  it('drops parameter filters and a parameter sort when the category changes', () => {
    const f: PartFilters = { ...emptyFilters, categoryId: T1, sort: `param.${T1}`, params: { [T1]: { eq: '1' } } };
    expect(withCategory(f, T2)).toMatchObject({ categoryId: T2, sort: 'name', params: {} });
    expect(withCategory({ ...f, sort: '-updatedAt' }, T2).sort).toBe('-updatedAt');
  });
  it('counts the filters, not the text, the category or the sort', () => {
    expect(activeFilterCount({ ...emptyFilters, q: 'x', sort: '-updatedAt' })).toBe(0);
    expect(activeFilterCount({ ...emptyFilters, categoryId: T1, status: 'all', params: { [T1]: { min: '1', max: '2' } } })).toBe(3);
    expect(activeFilterCount({ ...emptyFilters, categoryId: T1 })).toBe(0);
    expect(activeFilterCount({ ...emptyFilters, categoryId: T1, includeSubcategories: false })).toBe(1);
  });
});

describe('a barcode in the search text', () => {
  const sent = (q: string) => toListParams({ ...emptyFilters, q }).q;
  it('is sent without its printed spaces, and any other text as typed', () => {
    expect(sent(' 0 12345 67890 5 ')).toBe('012345678905');
    expect(sent('0123-4567')).toBe('0123-4567');
    expect(sent('M3 x 6')).toBe('M3 x 6');
    // The URL keeps what was typed.
    expect(toSearchParams({ ...emptyFilters, q: '0 12345 67890 5' }).get('q')).toBe('0 12345 67890 5');
  });
});
