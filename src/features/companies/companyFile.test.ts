// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { gitPatch } from '../../lib/gitPatch';
import { FileError } from '../../lib/yamlEdit';
import { editCompanyFile, readCompanyFile, suggestedCompany, companyFileValues, type FileCompany } from './companyFile';
import { COMPANY_FILE } from './companyFile.fixture';

const edit = (source: string, over: Partial<FileCompany>) => editCompanyFile(source, { ...readCompanyFile(source), ...over });
const aliases = (source: string, list: string[]) => edit(source, { aliases: list });
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof FileError ? e.code : e;
  }
  return 'no error';
};

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
function apply(content: string, patch: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'company-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'c.yaml'), content);
  writeFileSync(join(dir, 'x.patch'), patch);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--', 'x.patch'], { cwd: dir, stdio: 'pipe' });
  return readFileSync(join(dir, 'c.yaml'), 'utf8');
}

describe('readCompanyFile', () => {
  it('reads the fields with their defaults', () => {
    expect(readCompanyFile(COMPANY_FILE)).toEqual({
      key: 'acme', name: 'Acme Works', website: 'https://acme.example.com', description: '', isManufacturer: true, isSupplier: true,
      aliases: ['Acme', 'Acme Components', 'acme.example.com'], defaultCurrency: 'USD',
    });
    expect(readCompanyFile('key: a\nname: no\nisSupplier: true\naliases: ~\n')).toMatchObject({ name: 'no', aliases: [], isManufacturer: false });
  });

  it.each([
    ['aliases that are no list', 'key: a\naliases: x\n', 'field'],
    ['an empty alias item', 'key: a\naliases:\n  -\n', 'field'],
    ['a flag that is not a boolean', 'key: a\nisSupplier: yes\n', 'field'],
    ['anchors', 'key: a\nname: &n x\n', 'layout'],
    ['two documents', 'key: a\n---\nkey: b\n', 'layout'],
    ['bad YAML', 'key: "a\n', 'syntax'],
  ])('refuses %s', (_, source, expected) => {
    expect(code(() => readCompanyFile(source))).toBe(expected);
  });
});

describe('editCompanyFile', () => {
  const variants = [COMPANY_FILE, COMPANY_FILE.replace(/\n/g, '\r\n'), `\uFEFF${COMPANY_FILE}`, COMPANY_FILE.trimEnd()];

  it('gives the same bytes without a change, also after a round trip through the form', () => {
    for (const source of variants) {
      const file = readCompanyFile(source);
      expect(editCompanyFile(source, suggestedCompany(file, companyFileValues(file)))).toBe(source);
    }
  });

  it('keeps comments, spacing and quoting of what it changes', () => {
    expect(edit(COMPANY_FILE, { name: 'Acme Ltd', website: 'https://acme.example.org' }))
      .toBe(COMPANY_FILE.replace('name: Acme Works', 'name: Acme Ltd').replace('.example.com\nis', '.example.org\nis'));
  });

  it('touches only the aliases that changed', () => {
    expect(aliases(COMPANY_FILE, ['Acme', 'Acme Parts', 'acme.example.com'])).toBe(COMPANY_FILE.replace('Acme Components', 'Acme Parts'));
    expect(aliases(COMPANY_FILE, ['Acme', 'acme.example.com'])).toBe(COMPANY_FILE.replace('  - Acme Components # the shop\n', ''));
    expect(aliases(COMPANY_FILE, ['Acme', 'Acme Components', 'acme.example.com', 'no', 'a: b', '#1'])).toBe(
      COMPANY_FILE.replace('  - acme.example.com\n', '  - acme.example.com\n  - no\n  - "a: b"\n  - "#1"\n'),
    );
    expect(aliases(COMPANY_FILE, ['First', 'Acme', 'Acme Components', 'acme.example.com'])).toBe(COMPANY_FILE.replace('  - "Acme"\n', '  - First\n  - "Acme"\n'));
    expect(aliases(COMPANY_FILE, ['Acme Components', 'acme.example.com', 'Acme'])).toContain('  - Acme Components # the shop\n');
    expect(aliases(COMPANY_FILE, [])).not.toContain('aliases');
  });

  it('edits a one-line list in place, or writes it again without losing quoting', () => {
    const flow = 'key: a\nname: A\nisSupplier: true\naliases: [ "B", C ] # two\n';
    expect(aliases(flow, ['B', 'D'])).toBe(flow.replace(', C ]', ', D ]'));
    expect(aliases(flow, ['B', 'C', 'x, y'])).toBe(flow.replace('[ "B", C ]', '["B", C, "x, y"]'));
  });

  it('refuses a one-line list with comments inside when entries are added', () => {
    const source = 'key: a\nname: A\nisSupplier: true\naliases: [\n  B, # keep\n]\n';
    expect(code(() => aliases(source, ['B', 'C']))).toBe('unsafe');
  });

  it('adds fields at their place and takes emptied ones away', () => {
    const small = 'key: a\nname: A\nisSupplier: true\n';
    expect(edit(small, { defaultCurrency: 'TWD', aliases: ['B'], website: 'https://a.example.org', description: 'one\ntwo', isManufacturer: true })).toBe(
      'key: a\nname: A\nwebsite: https://a.example.org\ndescription: |-\n  one\n  two\nisManufacturer: true\nisSupplier: true\naliases:\n  - B\ndefaultCurrency: TWD\n',
    );
    expect(edit(COMPANY_FILE, { website: '', defaultCurrency: '' })).toBe(COMPANY_FILE.replace('website:   https://acme.example.com\n', '').replace('defaultCurrency: USD\n', ''));
    // A flag the file has is written as false; one it does not have stays left out.
    expect(edit(COMPANY_FILE, { isSupplier: false })).toBe(COMPANY_FILE.replace('isSupplier: true', 'isSupplier: false'));
    expect(edit(small, { name: 'B' })).not.toContain('isManufacturer');
    expect(aliases('key: a\nname: A\naliases: []\nisSupplier: true\n', ['B'])).toBe('key: a\nname: A\naliases:\n  - B\nisSupplier: true\n');
  });

  it('writes text that YAML would read otherwise in quotes', () => {
    for (const name of ['no', '0402', '10.0', 'null', '~', 'a: b', 'a #b', '- x', '[x]', '"x"', "it's", '{y}', '*z', 'tab\there']) {
      const after = edit(COMPANY_FILE, { name, aliases: [name] });
      expect(readCompanyFile(after)).toMatchObject({ name, aliases: [name] });
    }
  });

  it('applies with git apply', () => {
    for (const before of variants) {
      for (const after of [edit(before, { name: '新名稱' }), aliases(before, ['one']), aliases(before, []), edit(before, { description: 'a\nb', defaultCurrency: '' })]) {
        expect(apply(before, gitPatch('c.yaml', before, after))).toBe(after);
      }
    }
  });
});
