import { describe, expect, it } from 'vitest';
import { safeHttpUrl } from './safeHttpUrl';

describe('safeHttpUrl', () => {
  it('keeps http and https URLs', () => {
    expect(safeHttpUrl('https://example.org/a?b=1')).toBe('https://example.org/a?b=1');
    expect(safeHttpUrl('http://example.org')).toBe('http://example.org/');
  });
  it.each(['javascript:alert(1)', 'data:text/html,x', 'ftp://example.org', 'example.org', '', '  '])('drops %j', (v) => {
    expect(safeHttpUrl(v)).toBeUndefined();
  });
  it('drops null and undefined', () => {
    expect(safeHttpUrl(null)).toBeUndefined();
    expect(safeHttpUrl(undefined)).toBeUndefined();
  });
});
