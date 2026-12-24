import { ApiError } from '@team6083/ui';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { errorMessage, fieldIssues, fieldIssueText, splitFieldIssues } from './errors';

const err = (status: number, code: string, details: Record<string, unknown> = {}) => new ApiError(status, code, 'server english text', details);
let t: ReturnType<typeof i18n.getFixedT>;

beforeAll(async () => {
  await i18n.changeLanguage('en');
  t = i18n.getFixedT('en');
});

describe('errorMessage', () => {
  it('says "changed by someone else" for 412 and for a 409 version_conflict', () => {
    expect(errorMessage(t, err(412, 'version_conflict', { version: 5 }))).toBe('This was changed by someone else.');
    expect(errorMessage(t, err(409, 'version_conflict'))).toBe('This was changed by someone else.');
  });
  it('has a text for every code of the API, none of them the server\'s English', () => {
    for (const code of ['invalid_request', 'not_found', 'unauthenticated', 'missing_role', 'forbidden', 'invalid_variant', 'invalid_transition', 'invalid_parent', 'upstream_unavailable', 'internal_error', 'payload_too_large', 'method_not_allowed']) {
      const text = errorMessage(t, err(400, code));
      expect(text, code).not.toBe('server english text');
      expect(text, code).not.toMatch(/^errors:/);
    }
  });
  it('uses the generic message for an unknown code and for if_match_required', () => {
    expect(errorMessage(t, err(418, 'teapot'))).toBe(t('errors:generic'));
    expect(errorMessage(t, err(428, 'if_match_required'))).toBe(t('errors:generic'));
  });
  it('names what stops an in_use change, with counts', () => {
    const msg = errorMessage(t, err(409, 'in_use', { affectedSupplierParts: 3 }));
    expect(msg).toContain('3');
    expect(msg).toMatch(/supplier part/i);
    expect(errorMessage(t, err(409, 'in_use', { affectedSupplierParts: 1 }))).toMatch(/1 supplier part\b/);
    expect(errorMessage(t, err(409, 'in_use', { affectedManufacturerParts: 2, affectedSupplierParts: 1 }))).toMatch(/manufacturer/i);
    expect(errorMessage(t, err(409, 'in_use'))).toBe(t('errors:codes.in_use'));
  });
  const blocker = (objectType: string, count: unknown, ...labels: string[]) => ({ objectType, count, sample: labels.map((label, i) => ({ id: `65f0c1a2b3c4d5e6f7a8b9c${i}`, label })) });
  const blocked = (blockers?: unknown) => errorMessage(t, err(409, 'blocked_by_dependency', { blockers }));
  const head = () => t('errors:codes.blocked_by_dependency');

  it('names what blocks a change: the total and the sample labels, with an ellipsis when there are more', () => {
    expect(blocked([blocker('supplier_part', 7, '311-10K', '311-11K')])).toBe(`${head()} 7 supplier parts depend on it: 311-10K, 311-11K, …`);
    expect(blocked([blocker('manufacturer_part', 1, 'X-1')])).toBe(`${head()} 1 manufacturer part depends on it: X-1.`);
    expect(blocked([blocker('category', 2, 'Screws', 'Nuts'), blocker('part', 1, 'M3'), blocker('company', 3), blocker('parameter_template', 1)]))
      .toBe(`${head()} 2 categories depend on it: Screws, Nuts. 1 part depends on it: M3. 3 companies depend on it. 1 parameter template depends on it.`);
  });
  it('words it in Chinese', () => {
    const zh = i18n.getFixedT('zh-TW');
    expect(errorMessage(zh, err(409, 'blocked_by_dependency', { blockers: [blocker('supplier_part', 7, '311-10K', '311-11K')] })))
      .toBe(`${zh('errors:codes.blocked_by_dependency')} 有 7 個供應商零件依賴它：311-10K、311-11K、…`);
  });
  it('copes with missing or malformed blockers and unknown object types, showing no ids', () => {
    for (const blockers of [undefined, null, 'x', {}, [], [null, 1, 'x', {}]]) expect(blocked(blockers)).toBe(head());
    expect(blocked([blocker('warehouse', 2, 'A'), blocker('constructor', 2), blocker('part', 0), blocker('part', '2'), blocker('part', 1.5)])).toBe(head());
    expect(blocked([{ objectType: 'part', count: 2, sample: [null, { id: 'abc' }, { label: 5 }, { label: ' ' }] }])).toBe(`${head()} 2 parts depend on it.`);
    expect(blocked([{ objectType: 'part', count: 1, sample: 'x' }])).toBe(`${head()} 1 part depends on it.`);
    expect(blocked([blocker('part', 9, 'a', 'b', 'c', 'd', 'e', 'f')])).toBe(`${head()} 9 parts depend on it: a, b, c, d, e, …`);
  });
  it('says a record managed elsewhere cannot be changed here', () => {
    expect(errorMessage(t, err(409, 'managed_externally'))).toMatch(/git repository.*cannot be changed here/);
  });
  it('names the field of a duplicate (name, alias, sku, mpn) and its value', () => {
    for (const field of ['name', 'aliases[1]', 'sku', 'mpn']) {
      const msg = errorMessage(t, err(409, 'duplicate', { fields: [{ field }], value: 'X-1' }));
      expect(msg, field).toContain('X-1');
    }
    expect(errorMessage(t, err(409, 'duplicate', { fields: [{ field: 'sku' }], value: 'S1' }))).not.toBe(errorMessage(t, err(409, 'duplicate', { fields: [{ field: 'mpn' }], value: 'S1' })));
  });
  it('is generic about a duplicate without details', () => {
    expect(errorMessage(t, err(409, 'duplicate'))).toBe(t('errors:codes.duplicate'));
  });
  it('words upstream_unavailable and invalid_transition', () => {
    expect(errorMessage(t, err(503, 'upstream_unavailable'))).toMatch(/identity provider|unavailable/i);
    expect(errorMessage(t, err(409, 'invalid_transition'))).not.toBe(t('errors:generic'));
  });
});

describe('field errors', () => {
  const invalid = err(400, 'invalid_request', {
    fields: [
      { field: 'aliases[1]', code: 'duplicate', message: 'english' },
      { field: 'name', code: 'surrounding_whitespace', message: 'english' },
      { field: 'unmapped', code: 'weird', message: 'english' },
      { field: 'name', code: 'required', message: 'english' },
    ],
  });
  it('reads the field list of an invalid_request only', () => {
    expect(fieldIssues(invalid)).toHaveLength(4);
    expect(fieldIssues(err(409, 'duplicate', { fields: [{ field: 'name' }] }))).toEqual([]);
    expect(fieldIssues(new Error('x'))).toEqual([]);
  });
  it('translates by code, never the server\'s message; an unknown code reads as invalid', () => {
    expect(fieldIssueText(t, { field: 'name', code: 'required', message: 'english' })).toBe(t('errors:fieldCodes.required'));
    expect(fieldIssueText(t, { field: 'x', code: 'weird', message: 'english' })).toBe(t('errors:fieldCodes.invalid'));
    for (const code of ['required', 'invalid', 'too_long', 'too_short', 'out_of_range', 'unknown_field', 'surrounding_whitespace', 'not_found', 'duplicate']) {
      expect(fieldIssueText(t, { field: 'x', code, message: '' }), code).not.toMatch(/^errors:/);
      if (code !== 'invalid') expect(fieldIssueText(t, { field: 'x', code, message: '' }), code).not.toBe(t('errors:fieldCodes.invalid'));
    }
  });
  it('maps JSON paths onto form fields (the first message per field) and keeps the rest', () => {
    const resolve = (f: string) => (f.replace(/\[\d+\]$/, '') === 'aliases' ? 'aliases' : f === 'name' ? 'name' : undefined);
    const { byField, rest } = splitFieldIssues(t, invalid, resolve);
    expect(byField.aliases).toBe(t('errors:fieldCodes.duplicate'));
    expect(byField.name).toBe(t('errors:fieldCodes.surrounding_whitespace'));
    expect(rest).toEqual([{ field: 'unmapped', code: 'weird', message: 'english' }]);
  });
});
