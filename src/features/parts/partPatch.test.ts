// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { editPartFile, readPartFile } from './partFile';
import { PART_FILE } from './partFile.fixture';
import { gitPatch, patchFileName } from '../../lib/gitPatch';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Writes `content` at `path` in a new repository and applies the patch there; the file afterwards. */
function apply(path: string, content: string, patch: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'patch-'));
  dirs.push(dir);
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
  writeFileSync(join(dir, 'x.patch'), patch);
  git('add', '--', path);
  git('apply', '--', 'x.patch');
  return readFileSync(join(dir, path), 'utf8');
}

const rename = (source: string, name: string) => editPartFile(source, { ...readPartFile(source), name });
const relength = (source: string, value: string) =>
  editPartFile(source, { ...readPartFile(source), parameters: readPartFile(source).parameters.map((p) => (p.template === 'length' ? { ...p, value } : p)) });

describe('gitPatch', () => {
  it.each([
    ['a plain path', 'parts/bracket.yaml', PART_FILE],
    ['a path with spaces', 'parts/L brackets/M3 bracket.yaml', PART_FILE],
    ['a non-ASCII path', 'parts/支架／鋁/L 型 – M3.yaml', PART_FILE],
    ['a path with a quote and a backslash', 'parts/a "b" \\c.yaml', PART_FILE],
    ['CRLF line ends', 'parts/bracket.yaml', PART_FILE.replace(/\n/g, '\r\n')],
    ['no newline at the end', 'parts/bracket.yaml', PART_FILE.trimEnd()],
    ['CRLF and no newline at the end', 'parts/bracket.yaml', PART_FILE.replace(/\n/g, '\r\n').trimEnd()],
    ['a BOM', 'parts/bracket.yaml', `\uFEFF${PART_FILE}`],
  ])('applies with git apply: %s', (_, path, before) => {
    for (const after of [
      rename(before, '新名稱 – X'),
      editPartFile(before, { ...readPartFile(before), isAssembly: true, description: 'one\ntwo', parameters: [] }),
    ]) {
      expect(apply(path, before, gitPatch(path, before, after))).toBe(after);
    }
  });

  it('applies a change at the very end of a file without a final newline', () => {
    const before = 'key: a\nname: A\ncategory: c\nunit: m';
    for (const after of [`${before}\nisAssembly: true`, 'key: a\nname: A\ncategory: c', `${before}\n`]) {
      expect(apply('a.yaml', before, gitPatch('a.yaml', before, after))).toBe(after);
    }
  });

  it('still applies when the file changed elsewhere, and refuses when the same lines changed', () => {
    const patch = gitPatch('p.yaml', PART_FILE, relength(PART_FILE, '12'));
    const elsewhere = `# new first line\n# second\n${PART_FILE.replace('packQuantity: 100', 'packQuantity: 500')}`;
    expect(apply('p.yaml', elsewhere, patch)).toBe(relength(elsewhere, '12'));
    expect(() => apply('p.yaml', relength(PART_FILE, '11'), patch)).toThrow(/patch does not apply/);
  });

  it('does not apply to another place that looks the same', () => {
    const items = (second: string) => `key: a\nlist:\n  - a: 1\n    b: 2\n    c: 3\n    value: 0\n    d: 4\n    e: 5\n    f: 6\nother:\n  - a: 1\n    b: 2\n    c: 3\n    value: ${second}\n    d: 4\n    e: 5\n    f: 6\n`;
    const patch = gitPatch('p.yaml', items('0'), items('9'));
    expect(apply('p.yaml', items('0'), patch)).toBe(items('9'));
    // Somebody else changed the second place: the first one still reads as before and must be left alone.
    expect(() => apply('p.yaml', items('7'), patch)).toThrow(/patch does not apply/);
  });

  it('is empty without a change, and uses three lines of context', () => {
    expect(gitPatch('p.yaml', PART_FILE, PART_FILE)).toBe('');
    const patch = gitPatch('p.yaml', PART_FILE, rename(PART_FILE, 'New'));
    expect(patch).toContain('--- a/p.yaml\n+++ b/p.yaml\n@@ -3,7 +3,7 @@\n');
  });
});

describe('patchFileName', () => {
  it('is the key, or "part" for one that could not be typed safely', () => {
    expect(patchFileName('bracket-m3.v2_a')).toBe('bracket-m3.v2_a.patch');
    for (const key of ['', '-rf', "a'b", 'a b', '../a', '.a', 'A']) expect(patchFileName(key)).toBe('part.patch');
  });
});
