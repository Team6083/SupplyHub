import { describe, expect, it } from 'vitest';
import { isActive, navLinks } from './AppFrame';

const t = (key: string) => key;
type Link = { href: string; label: string; active?: boolean; items?: unknown };
const links = (pathname: string, denied: boolean) => navLinks(t, pathname, () => denied) as unknown as Link[];

describe('navLinks', () => {
  it('is flat: Parts and Companies are top-level links, not a group', () => {
    const l = links('/parts', false);
    expect(l.map((i) => i.href)).toEqual(['/parts', '/companies']);
    expect(l.every((i) => i.items === undefined)).toBe(true);
  });
  it('marks the current page, subpages included', () => {
    expect(links('/parts/abc', false).map((i) => i.active)).toEqual([true, false]);
    expect(links('/companies/new', false).map((i) => i.active)).toEqual([false, true]);
  });
  it('leaves an entry out only when its backend said 403', () => {
    expect(links('/parts', true)).toEqual([]);
    expect(links('/parts', false)).toHaveLength(2);
  });
});

describe('isActive', () => {
  it('matches a page and its subpages, not a sibling that shares a prefix', () => {
    expect(isActive('/parts', '/parts')).toBe(true);
    expect(isActive('/parts', '/parts/1')).toBe(true);
    expect(isActive('/parts', '/partsx')).toBe(false);
  });
});
