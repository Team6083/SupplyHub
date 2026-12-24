import { describe, expect, it } from 'vitest';
import { sourceFileUrl } from './sourceFileUrl';

describe('sourceFileUrl', () => {
  it('joins the source URL and the path, encoding every segment', () => {
    expect(sourceFileUrl('https://git.example.org/parts/blob/main', 'parts/screws/m3.yaml')).toBe('https://git.example.org/parts/blob/main/parts/screws/m3.yaml');
    expect(sourceFileUrl('https://git.example.org/repo/', 'a b/#1?/100%.yaml')).toBe('https://git.example.org/repo/a%20b/%231%3F/100%25.yaml');
  });
  it('gives nothing without an http(s) URL', () => {
    for (const base of [null, undefined, '', 'javascript:alert(1)', 'ssh://git.example.org/repo', 'not a url']) {
      expect(sourceFileUrl(base, 'a.yaml'), String(base)).toBeUndefined();
    }
  });
  it('gives nothing for a path that would leave the source', () => {
    expect(sourceFileUrl('https://git.example.org/repo', '../other')).toBeUndefined();
    expect(sourceFileUrl('https://git.example.org/repo', 'a/./b')).toBeUndefined();
  });
});
