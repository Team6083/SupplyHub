import { describe, expect, it } from 'vitest';
import { editPartFile, PartFileError, readPartFile, type FilePart } from './partFile';
import { PART_FILE } from './partFile.fixture';

const edit = (source: string, over: Partial<FilePart>) => editPartFile(source, { ...readPartFile(source), ...over });
const param = (source: string, template: string, over: Partial<{ value: string; unit: string }>) =>
  edit(source, { parameters: readPartFile(source).parameters.map((p) => (p.template === template ? { ...p, ...over } : p)) });
/** The lines that differ, as [removed, added]. */
function changed(before: string, after: string): [string[], string[]] {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return [a.slice(start, a.length - end), b.slice(start, b.length - end)];
}
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof PartFileError ? e.code : e;
  }
  return 'no error';
};

describe('readPartFile', () => {
  it('reads the fields with their defaults, keeping text as written', () => {
    expect(readPartFile(PART_FILE)).toEqual({
      key: 'bracket-m3', name: 'L 型支架 – M3', description: '鋁合金／陽極處理，兩孔。', category: 'brackets', variantOf: 'bracket', unit: '',
      trackingMode: 'quantity', isTemplate: false, isVirtual: false, isPurchaseable: true, isAssembly: false, variantParameters: [],
      parameters: [
        { template: 'length', value: '10.0', unit: 'mm' },
        { template: 'size-code', value: '0805', unit: '' },
        { template: 'coated', value: 'no', unit: '' },
      ],
    });
  });
  it('takes null as left out', () => {
    expect(readPartFile('key: a\nname: A\ncategory: c\nunit: ~\ndescription:\nisVirtual: null\nparameters:\n')).toMatchObject({ unit: '', description: '', isVirtual: false, parameters: [] });
  });
});

describe('editPartFile', () => {
  it('gives the same bytes for an unedited part, also with CRLF, a BOM or no final newline', () => {
    for (const source of [PART_FILE, PART_FILE.replace(/\n/g, '\r\n'), `\uFEFF${PART_FILE}`, PART_FILE.trimEnd()]) {
      expect(edit(source, {})).toBe(source);
    }
  });

  it('changes only the line of a changed field, keeping its comment', () => {
    expect(changed(PART_FILE, edit(PART_FILE, { name: 'L 型支架 – M4' }))).toEqual([['name: L 型支架 – M3 # shown in lists'], ['name: L 型支架 – M4 # shown in lists']]);
    expect(changed(PART_FILE, param(PART_FILE, 'length', { value: '12' }))).toEqual([['    value: 10.0 # nominal'], ['    value: 12 # nominal']]);
  });

  it('keeps the quoting of a value', () => {
    expect(changed(PART_FILE, param(PART_FILE, 'size-code', { value: '0603' }))).toEqual([['    value: "0805"'], ['    value: "0603"']]);
    expect(changed("key: a\nname: 'it''s'\ncategory: c\n", edit("key: a\nname: 'it''s'\ncategory: c\n", { name: "it's new" }))[1]).toEqual(["name: 'it''s new'"]);
  });

  it.each([
    'true', 'False', 'null', '~', ' padded ', 'a: b', 'a #b', '', '#x', '- x', '[x]', '{x}', '&x', '*x', '!x', '|', '>', '%x', '@x', '`x', '"x', "'x", '?', '-',
    'x:', 'two\nlines', 'two\nlines\n', 'tab\there', 'sep\u2028here', 'nel\u0085here', ' \nindented', 'back\\slash "quoted"',
  ])('writes %j so that it reads back as the same text', (value) => {
    const named = edit(PART_FILE, { name: value });
    expect(readPartFile(named).name).toBe(value);
    const valued = param(PART_FILE, 'coated', { value });
    expect(readPartFile(valued).parameters[2]!.value).toBe(value);
  });

  it.each(['3', '-5', '10.0', '0805', '1e3', 'no', '1 1/4', 'a-b', '鋁／銅 – x'])('leaves %j unquoted', (value) => {
    expect(param(PART_FILE, 'coated', { value })).toContain(`value: ${value}\n`);
  });

  it('adds fields in the format\'s order, around comments and unknown fields', () => {
    const out = edit(PART_FILE, { unit: 'm', trackingMode: 'serialized', isAssembly: true });
    expect(changed(PART_FILE, out)).toEqual([[], ['unit: m', 'trackingMode: serialized', 'isAssembly: true']]);
    expect(out).toContain('variantOf: bracket\nunit: m\n');
    // The comment above the list stays with the list.
    expect(out).toContain('isAssembly: true\n# measured on the sample\nparameters:');
  });

  it('adds nothing for a default the file leaves out', () => {
    expect(edit(PART_FILE, { unit: '', trackingMode: 'quantity', isPurchaseable: true, isVirtual: false })).toBe(PART_FILE);
  });

  it('removes a cleared description or unit, and a default trackingMode; a boolean is written', () => {
    const source = 'key: a\nname: A\ndescription: d\ncategory: c\nunit: m # metres\ntrackingMode: serialized\nisPurchaseable: false\n';
    expect(edit(source, { description: '', unit: '', trackingMode: 'quantity', isPurchaseable: true })).toBe('key: a\nname: A\ncategory: c\nisPurchaseable: true\n');
  });

  it('keeps a missing final newline and CRLF when adding and removing at the end', () => {
    const source = 'key: a\r\nname: A\r\ncategory: c\r\nunit: m';
    expect(edit(source, { unit: '' })).toBe('key: a\r\nname: A\r\ncategory: c');
    expect(edit(source, { isAssembly: true })).toBe(`${source}\r\nisAssembly: true`);
    const crlf = PART_FILE.replace(/\n/g, '\r\n');
    const out = edit(crlf, { description: 'one\ntwo', parameters: [...readPartFile(crlf).parameters, { template: 'mass', value: '3', unit: 'g' }] });
    expect(out.split('\r\n').join('')).not.toContain('\n');
    expect(readPartFile(out).description).toBe('one\ntwo');
  });

  it('edits block texts, keeping the blank lines around them', () => {
    const source = 'key: a\nname: A\ndescription: |\n  first\n  second\n\ncategory: c\n';
    expect(edit(source, { description: 'first\nthird\n' })).toBe('key: a\nname: A\ndescription: |\n  first\n  third\n\ncategory: c\n');
    expect(edit(source, { description: 'one line' })).toBe('key: a\nname: A\ndescription: one line\n\ncategory: c\n');
    expect(edit(source, { description: '' })).toBe('key: a\nname: A\n\ncategory: c\n');
    const folded = 'key: a\nname: A\ndescription: >-\n  folded\n  text\ncategory: c\n';
    expect(readPartFile(edit(folded, { description: 'new\ntext' })).description).toBe('new\ntext');
  });

  it('adds, removes and changes parameters line by line', () => {
    const { parameters } = readPartFile(PART_FILE);
    const added = edit(PART_FILE, { parameters: [...parameters, { template: 'mass', value: '3', unit: 'g' }] });
    expect(changed(PART_FILE, added)).toEqual([[], ['  - template: mass', '    value: 3', '    unit: g']]);
    const removed = edit(PART_FILE, { parameters: parameters.filter((p) => p.template !== 'size-code') });
    expect(changed(PART_FILE, removed)).toEqual([['  - template: size-code', '    value: "0805"'], []]);
    expect(changed(PART_FILE, param(PART_FILE, 'length', { unit: '' }))).toEqual([['    unit: mm'], []]);
    expect(changed(PART_FILE, param(PART_FILE, 'coated', { unit: 'x' }))).toEqual([[], ['    unit: x']]);
  });

  it('removes the list with its last parameter, and creates one when there is none', () => {
    const out = edit(PART_FILE, { parameters: [] });
    expect(out).not.toContain('parameters');
    expect(out).toContain('manufacturerParts:\n  - key: bracket-m3-acme');
    const again = edit(out, { parameters: [{ template: 'length', value: '5', unit: 'mm' }] });
    // In the format's order: after variantOf, and above the comment that now precedes manufacturerParts.
    expect(again).toContain('variantOf: bracket\nparameters:\n  - template: length\n    value: 5\n    unit: mm\n# measured on the sample\nmanufacturerParts:');
    for (const empty of ['parameters: []\n', 'parameters:\n']) {
      expect(edit(`key: a\nname: A\ncategory: c\n${empty}`, { parameters: [{ template: 't', value: '1', unit: '' }] })).toBe('key: a\nname: A\ncategory: c\nparameters:\n  - template: t\n    value: 1\n');
    }
  });

  it('handles one-line lists, items on their own dash line, and lists without indent', () => {
    const flow = 'key: a\nname: A\ncategory: c\nparameters: [{template: x, value: 1}, {template: y, value: 2}]\n';
    expect(param(flow, 'y', { value: 'a, b' })).toContain('[{template: x, value: 1}, {template: y, value: "a, b"}]');
    expect(param(flow, 'x', { unit: 'mm' })).toContain('[{template: x, value: 1, unit: mm}, {template: y, value: 2}]');
    expect(edit(flow, { parameters: [{ template: 'y', value: '2', unit: '' }] })).toBe('key: a\nname: A\ncategory: c\nparameters:\n  - template: y\n    value: 2\n');
    const flush = 'key: a\nname: A\ncategory: c\nparameters:\n-\n  unit: mm\n  template: x\n  value: 1\n- unit: g\n  template: y\n  value: 2\n';
    expect(param(flush, 'y', { unit: '' })).toContain('- template: y\n  value: 2\n');
    expect(edit(flush, { parameters: readPartFile(flush).parameters.filter((p) => p.template === 'y') })).toBe('key: a\nname: A\ncategory: c\nparameters:\n- unit: g\n  template: y\n  value: 2\n');
    const appended = edit(flush, { parameters: [...readPartFile(flush).parameters, { template: 'z', value: '3', unit: '' }] });
    expect(appended).toBe(`${flush}- template: z\n  value: 3\n`);
  });

  it('keeps the key and variantOf, whatever is asked', () => {
    expect(edit(PART_FILE, { key: 'other', variantOf: null })).toBe(PART_FILE);
  });

  it.each([
    ['anchors and aliases', 'key: a\nname: &n A\ncategory: c\ndescription: *n\n', 'layout'],
    ['several documents', 'key: a\n---\nkey: b\n', 'layout'],
    ['a list as root', '- key: a\n', 'layout'],
    ['an empty file', '', 'layout'],
    ['a one-line root', '{key: a, name: A}\n', 'layout'],
    ['a tag', 'key: a\nname: !secret A\n', 'layout'],
    ['broken YAML', 'key: a\nname: "A\n', 'syntax'],
    ['a repeated field', 'key: a\nkey: b\n', 'syntax'],
    ['a list for a text', 'key: a\nname: [A]\n', 'field'],
    ['a text for a boolean', 'key: a\nisVirtual: yes\n', 'field'],
    ['an unknown trackingMode', 'key: a\ntrackingMode: other\n', 'field'],
    ['a template listed twice', 'key: a\nparameters:\n  - {template: t, value: 1}\n  - {template: t, value: 2}\n', 'field'],
  ])('refuses %s', (_, source, expected) => {
    expect(code(() => readPartFile(source))).toBe(expected);
  });
});

describe('variantParameters', () => {
  const file = 'key: a\nname: A\ncategory: c\nisTemplate: true\nvariantParameters:\n  - length\n  - size-code\nparameters:\n  - template: coated\n    value: no\n';

  it('is read, and kept as written when something else changes', () => {
    expect(readPartFile(file).variantParameters).toEqual(['length', 'size-code']);
    expect(editPartFile(file, { ...readPartFile(file), name: 'B' })).toBe(file.replace('name: A', 'name: B'));
  });

  it('is removed with the template flag, also when empty', () => {
    const off = (source: string) => editPartFile(source, { ...readPartFile(source), isTemplate: false, variantParameters: [] });
    expect(off(file)).toBe(file.replace('isTemplate: true\nvariantParameters:\n  - length\n  - size-code\n', 'isTemplate: false\n'));
    expect(off('key: a\nisTemplate: true\nvariantParameters: []\n')).toBe('key: a\nisTemplate: false\n');
  });
});
