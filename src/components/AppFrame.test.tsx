import { describe, expect, it } from 'vitest';
import { isActive, navGroups } from './AppFrame';

const t = (key: string) => key;
type Group = { label: string; items: { href: string; active?: boolean }[] };
const groups = (pathname: string, denied: boolean) => navGroups(t, pathname, denied) as unknown as Group[];

describe('navGroups', () => {
  it('has one group, "Parts", with Parts and Companies', () => {
    const g = groups('/parts', false);
    expect(g).toHaveLength(1);
    expect(g[0]!.label).toBe('nav.groups.parts');
    expect(g[0]!.items.map((i) => i.href)).toEqual(['/parts', '/companies']);
  });
  it('marks the current section, subpages included', () => {
    expect(groups('/parts/abc', false)[0]!.items.map((i) => i.active)).toEqual([true, false]);
    expect(groups('/companies/new', false)[0]!.items.map((i) => i.active)).toEqual([false, true]);
  });
  it('empties the group only when the backend said 403, so the section can show its own state otherwise', () => {
    expect(groups('/parts', true)[0]!.items).toEqual([]);
    expect(groups('/parts', false)[0]!.items).toHaveLength(2);
  });
});

describe('isActive', () => {
  it('matches a page and its subpages, not a sibling that shares a prefix', () => {
    expect(isActive('/parts', '/parts')).toBe(true);
    expect(isActive('/parts', '/parts/1')).toBe(true);
    expect(isActive('/parts', '/partsx')).toBe(false);
  });
});
