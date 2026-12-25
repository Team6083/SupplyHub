import { describe, expect, it } from 'vitest';
import { isActive, navLinks, type NavRoles } from './AppFrame';
import type { ServiceName } from '../configSchema';

const t = (key: string) => key;
type Link = { href: string; label: string; active?: boolean; items?: unknown };
const links = (pathname: string, denied: boolean) => navLinks(t, pathname, () => denied) as unknown as Link[];
const hubLinks = (pathname: string, roles: NavRoles, denied: ServiceName[] = []) => navLinks(t, pathname, (s) => denied.includes(s), roles) as unknown as Link[];
const everything: NavRoles = { isSystemAdmin: true };

describe('navLinks', () => {
  it('is flat: the entries are top-level links, not a group', () => {
    const l = links('/parts', false);
    expect(l.map((i) => i.href)).toEqual(['/parts', '/companies', '/batches']);
    expect(l.map((i) => i.label)).toEqual(['nav.parts', 'nav.companies', 'nav.purchasing']);
    expect(l.every((i) => i.items === undefined)).toBe(true);
  });
  it('marks the current page, subpages included', () => {
    expect(links('/parts/abc', false).map((i) => i.active)).toEqual([true, false, false]);
    expect(links('/companies/new', false).map((i) => i.active)).toEqual([false, true, false]);
  });
  it('leaves an entry out only when its backend said 403', () => {
    expect(links('/parts', true)).toEqual([]);
    expect(links('/parts', false)).toHaveLength(3);
  });
  it('has one Purchasing entry for everyone, and Admin for system admins only', () => {
    expect(hubLinks('/', everything).map((i) => i.href)).toEqual(['/parts', '/companies', '/batches', '/admin']);
    expect(hubLinks('/', {}).map((i) => i.href)).toEqual(['/parts', '/companies', '/batches']);
    expect(hubLinks('/', { isSystemAdmin: false }).map((i) => i.href)).toEqual(['/parts', '/companies', '/batches']);
  });
  it('keeps the two backends apart', () => {
    expect(hubLinks('/', everything, ['procurementHub']).map((i) => i.href)).toEqual(['/parts', '/companies']);
    expect(hubLinks('/', everything, ['partbook']).map((i) => i.href)).toEqual(['/batches', '/admin']);
  });
  it('marks Purchasing on every page of the section', () => {
    const active = (pathname: string) => hubLinks(pathname, everything).filter((i) => i.active).map((i) => i.href);
    for (const path of ['/batches/1', '/purchasing', '/vendor-orders/1', '/receiving', '/deliveries/new']) expect(active(path)).toEqual(['/batches']);
    expect(active('/admin/reference-rates')).toEqual(['/admin']);
  });
});

describe('isActive', () => {
  it('matches a page and its subpages, not a sibling that shares a prefix', () => {
    expect(isActive('/parts', '/parts')).toBe(true);
    expect(isActive('/parts', '/parts/1')).toBe(true);
    expect(isActive('/parts', '/partsx')).toBe(false);
  });
});
