import { describe, expect, it } from 'vitest';
import { githubFile, githubSource } from './githubSource';

describe('githubSource', () => {
  it('reads blob and tree URLs, with a ref that may contain slashes', () => {
    expect(githubSource('https://github.com/example-org/parts/blob/main')).toEqual({ owner: 'example-org', repo: 'parts', ref: 'main' });
    expect(githubSource('https://github.com/example-org/parts.data/tree/release/2026/')).toEqual({ owner: 'example-org', repo: 'parts.data', ref: 'release/2026' });
  });
  it.each([
    null, undefined, '', 'https://github.com/example-org/parts', 'https://github.com/example-org/parts/blob/',
    'http://github.com/example-org/parts/blob/main', 'https://git.example.org/example-org/parts/blob/main',
    'https://github.com.example.org/o/r/blob/main', 'https://user@github.com/o/r/blob/main', 'https://github.com/o/r/blob/main?x=1',
    'https://github.com/o/r/blob/../main', 'https://github.com/o/r/blob/a//b', 'https://github.com/o/r/blob/%2E%2E', 'https://github.com/o/../blob/main',
    'https://github.com/o/r/blob/%zz', 'https://github.com/o/r/edit/main',
  ])('gives nothing for %s', (url) => expect(githubSource(url)).toBeUndefined());
});

describe('githubFile', () => {
  const source = { owner: 'o', repo: 'r', ref: 'feature/x#1' };
  it('encodes every segment of the ref and the path', () => {
    expect(githubFile(source, 'parts/M3 screw #1 ／.yaml')).toEqual({
      rawUrl: 'https://raw.githubusercontent.com/o/r/feature/x%231/parts/M3%20screw%20%231%20%EF%BC%8F.yaml',
      editUrl: 'https://github.com/o/r/edit/feature/x%231/parts/M3%20screw%20%231%20%EF%BC%8F.yaml',
    });
  });
  it.each(['../a.yaml', 'a/./b.yaml', '/a.yaml', 'a//b.yaml', '', 'a\nb.yaml'])('refuses the path %j', (path) => {
    expect(githubFile(source, path)).toBeUndefined();
  });
});
