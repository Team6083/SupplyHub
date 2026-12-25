// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { gitPatch } from '../../lib/gitPatch';
import { FileError } from '../../lib/yamlEdit';
import { editLinkFile, readLinkFile, type FileManufacturerPart, type FileSupplierPart } from './linkFile';
import { PART_FILE } from './partFile.fixture';

const MP = 'bracket-m3-acme';
const SP = 'bracket-m3-shop';
const mp = (source: string, over: Partial<FileManufacturerPart>, key = MP) =>
  editLinkFile(source, 'manufacturerParts', { ...readLinkFile(source, 'manufacturerParts', key)!.record, ...over });
const sp = (source: string, over: Partial<FileSupplierPart>, key = SP) =>
  editLinkFile(source, 'supplierParts', { ...readLinkFile(source, 'supplierParts', key)!.record, ...over });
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
  const dir = mkdtempSync(join(tmpdir(), 'link-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'p.yaml'), content);
  writeFileSync(join(dir, 'x.patch'), patch);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--', 'x.patch'], { cwd: dir, stdio: 'pipe' });
  return readFileSync(join(dir, 'p.yaml'), 'utf8');
}

/** Two items that look alike, a first field on the dash line, one-line items and fields unknown here. */
const TWO = `key: a
name: A
category: c
manufacturerParts:
  - key: one
    company: acme
    mpn: '0402'
    other: kept # unknown
  - company: acme
    key: two
    mpn: "10.0"
    description: |
      first
      second

supplierParts:
  - {key: s1, company: acme, sku: no, adopt: {id: x, version: 1}}
  - key: s2
    company: acme
    url: https://shop.example.com/x
`;

describe('readLinkFile', () => {
  it('reads an item with its defaults, and what the form chooses from', () => {
    expect(readLinkFile(PART_FILE, 'supplierParts', SP)).toEqual({
      record: { key: SP, company: 'acme', manufacturerPart: MP, sku: '311-10K', url: '', gtin: '', packQuantity: '100', packUnit: '', description: '' },
      unit: '',
      manufacturerParts: [{ key: MP, mpn: '0805' }],
    });
    expect(readLinkFile(TWO, 'supplierParts', 's1')!.record).toMatchObject({ sku: 'no', packQuantity: '1' });
  });

  it('does not find an item the file does not hold', () => {
    expect(readLinkFile(PART_FILE, 'manufacturerParts', SP)).toBeUndefined();
    expect(readLinkFile('key: a\n', 'supplierParts', SP)).toBeUndefined();
  });

  it.each([
    ['an item that is no mapping', 'key: a\nsupplierParts:\n  - x\n', 'field'],
    ['a key listed twice', 'key: a\nsupplierParts:\n  - {key: s}\n  - {key: s}\n', 'field'],
    ['a value of the wrong kind', 'key: a\nsupplierParts:\n  - {key: s, sku: [1]}\n', 'field'],
    ['anchors', 'key: a\nsupplierParts:\n  - &x {key: s}\n', 'layout'],
  ])('refuses %s', (_, source, expected) => {
    expect(code(() => readLinkFile(source, 'supplierParts', 's'))).toBe(expected);
  });
});

describe('editLinkFile', () => {
  const variants = [PART_FILE, PART_FILE.replace(/\n/g, '\r\n'), `\uFEFF${PART_FILE}`, PART_FILE.trimEnd()];

  it('gives the same bytes without a change', () => {
    for (const source of variants) {
      expect(mp(source, {})).toBe(source);
      expect(sp(source, {})).toBe(source);
    }
    for (const key of ['one', 'two']) expect(mp(TWO, {}, key)).toBe(TWO);
  });

  it('changes only the lines of the item', () => {
    expect(mp(PART_FILE, { mpn: '0402' })).toBe(PART_FILE.replace('mpn: 0805', 'mpn: 0402'));
    expect(sp(PART_FILE, { sku: 'no', packQuantity: '10.0' })).toBe(PART_FILE.replace('311-10K   #', 'no   #').replace('packQuantity: 100', 'packQuantity: 10.0'));
    expect(mp(TWO, { mpn: "it's" }, 'one')).toBe(TWO.replace("'0402'", "'it''s'"));
    expect(mp(TWO, { mpn: '11' }, 'two')).toBe(TWO.replace('"10.0"', '"11"'));
    expect(mp(TWO, { description: 'first\nchanged\n' }, 'two')).toBe(TWO.replace('      second', '      changed'));
  });

  it('adds fields in the order of the format and takes emptied ones away', () => {
    expect(sp(PART_FILE, { url: 'https://shop.example.com', packUnit: 'm', description: 'a: b' })).toBe(
      PART_FILE.replace('# odd spacing stays\n', '# odd spacing stays\n    url: https://shop.example.com\n').replace('packQuantity: 100\n', 'packQuantity: 100\n    packUnit: m\n    description: "a: b"\n'),
    );
    expect(sp(PART_FILE, { manufacturerPart: '', packQuantity: '1' })).toBe(PART_FILE.replace(`    manufacturerPart: ${MP}\n`, '').replace('    packQuantity: 100\n', ''));
    // The first field of an item shares its line with the dash.
    expect(mp(TWO, { company: 'other' }, 'two')).toBe(TWO.replace('  - company: acme\n    key: two', '  - company: other\n    key: two'));
    expect(mp(TWO, { url: 'https://m.example.com' }, 'two')).toBe(TWO.replace('"10.0"\n', '"10.0"\n    url: https://m.example.com\n'));
  });

  it('edits one-line items, keeping what it does not know', () => {
    expect(sp(TWO, { sku: 'x, y' }, 's1')).toBe(TWO.replace('sku: no', 'sku: "x, y"'));
    expect(sp(TWO, { url: 'https://s.example.com', packQuantity: '5' }, 's1')).toBe(TWO.replace('sku: no,', 'sku: no, url: https://s.example.com, packQuantity: 5,'));
    expect(sp(TWO, { sku: '' }, 's1')).toBe(TWO.replace('sku: no, ', ''));
    expect(sp(TWO, { manufacturerPart: 'one' }, 's1')).toBe(TWO.replace('company: acme, sku', 'company: acme, manufacturerPart: one, sku'));
  });

  it('writes text that YAML would read otherwise in quotes', () => {
    for (const mpn of ['no', '0402', '10.0', 'null', 'a: b', 'a #b', '- x', '[x]', "it's", 'a,b}', '"q"']) {
      expect(readLinkFile(mp(PART_FILE, { mpn }), 'manufacturerParts', MP)!.record.mpn).toBe(mpn);
      expect(readLinkFile(sp(TWO, { sku: mpn }, 's1'), 'supplierParts', 's1')!.record.sku).toBe(mpn);
    }
  });

  it('applies with git apply', () => {
    for (const before of [...variants, TWO, TWO.replace(/\n/g, '\r\n'), TWO.trimEnd()]) {
      const key = before.includes('key: two') ? 'two' : MP;
      const after = mp(before, { url: 'https://m.example.com/新', description: '' }, key);
      expect(apply(before, gitPatch('p.yaml', before, after))).toBe(after);
    }
    const after = sp(PART_FILE.trimEnd(), { description: 'at the end' });
    expect(apply(PART_FILE.trimEnd(), gitPatch('p.yaml', PART_FILE.trimEnd(), after))).toBe(after);
  });
});

describe('barcode in the file', () => {
  const GTIN = '012345678905';
  const added = PART_FILE.replace('    packQuantity: 100\n', `    gtin: "${GTIN}"\n    packQuantity: 100\n`);
  const unquoted = added.replace(`"${GTIN}"`, GTIN);

  it('is added in quotes before the pack quantity, and taken away again', () => {
    expect(sp(PART_FILE, { gtin: GTIN })).toBe(added);
    expect(sp(added, { gtin: '' })).toBe(PART_FILE);
    expect(sp(TWO, { gtin: GTIN }, 's1')).toBe(TWO.replace('sku: no,', `sku: no, gtin: "${GTIN}",`));
    expect(sp(TWO, { gtin: GTIN }, 's2')).toBe(TWO.replace('/x\n', `/x\n    gtin: "${GTIN}"\n`));
  });

  it('is quoted when a plain value is replaced, and keeps the style of a quoted one', () => {
    for (const [before, after] of [
      [GTIN, '"96385074"'],
      [`"${GTIN}"`, '"96385074"'],
      [`'${GTIN}'`, "'96385074'"],
      ['null', '"96385074"'],
      ['', '"96385074"'],
      ['|-\n      012345678905', '"96385074"'],
    ]) {
      const source = added.replace(`gtin: "${GTIN}"`, `gtin: ${before}`.trimEnd());
      const result = sp(source, { gtin: '96385074' });
      expect(result).toContain(`gtin: ${after}\n`);
      expect(readLinkFile(result, 'supplierParts', SP)!.record.gtin).toBe('96385074');
    }
    expect(sp(TWO.replace('sku: no,', `sku: no, gtin: ${GTIN},`), { gtin: '96385074' }, 's1')).toBe(TWO.replace('sku: no,', 'sku: no, gtin: "96385074",'));
  });

  it('leaves an unquoted one as it is when another field changes', () => {
    expect(readLinkFile(unquoted, 'supplierParts', SP)!.record.gtin).toBe(GTIN);
    expect(sp(unquoted, {})).toBe(unquoted);
    expect(sp(unquoted, { packQuantity: '50' })).toBe(unquoted.replace('packQuantity: 100', 'packQuantity: 50'));
  });

  it('applies with git apply', () => {
    for (const before of [PART_FILE, unquoted, PART_FILE.replace(/\n/g, '\r\n'), PART_FILE.trimEnd()]) {
      const after = sp(before, { gtin: '96385074' });
      expect(apply(before, gitPatch('p.yaml', before, after))).toBe(after);
    }
  });
});
