import { describe, expect, it } from 'vitest';
import { isActive, navLinks, type NavRoles } from './AppFrame';
import type { ServiceName } from '../configSchema';

const t = (key: string) => key;
type Link = { href: string; label: string; active?: boolean; items?: unknown };
const links = (pathname: string, denied: boolean) => navLinks(t, pathname, () => denied) as unknown as Link[];
const hubLinks = (pathname: string, roles: NavRoles, denied: ServiceName[] = []) => navLinks(t, pathname, (s) => denied.includes(s), roles) as unknown as Link[];
const everything: NavRoles = { isPurchaser: true, isSystemAdmin: true, canSeeReceiving: true };

describe('navLinks', () => {
  it('is flat: the entries are top-level links, not a group', () => {
    const l = links('/parts', false);
    expect(l.map((i) => i.href)).toEqual(['/parts', '/companies', '/batches']);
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
  it('adds the purchasing entries by role, in order', () => {
    expect(hubLinks('/', everything).map((i) => i.href)).toEqual(['/parts', '/companies', '/batches', '/purchasing', '/receiving', '/admin']);
    expect(hubLinks('/', { canSeeReceiving: true }).map((i) => i.href)).toEqual(['/parts', '/companies', '/batches', '/receiving']);
    expect(hubLinks('/', { isSystemAdmin: true, canSeeReceiving: true }).map((i) => i.href)).toEqual(['/parts', '/companies', '/batches', '/receiving', '/admin']);
  });
  it('keeps the two backends apart', () => {
    expect(hubLinks('/', everything, ['procurementHub']).map((i) => i.href)).toEqual(['/parts', '/companies']);
    expect(hubLinks('/', everything, ['partbook']).map((i) => i.href)).toEqual(['/batches', '/purchasing', '/receiving', '/admin']);
  });
  it('marks Purchasing on vendor orders and Receiving on deliveries', () => {
    const active = (pathname: string) => hubLinks(pathname, everything).filter((i) => i.active).map((i) => i.href);
    expect(active('/vendor-orders/1')).toEqual(['/purchasing']);
    expect(active('/deliveries/new')).toEqual(['/receiving']);
    expect(active('/admin/vendors')).toEqual(['/admin']);
  });
});

describe('isActive', () => {
  it('matches a page and its subpages, not a sibling that shares a prefix', () => {
    expect(isActive('/parts', '/parts')).toBe(true);
    expect(isActive('/parts', '/parts/1')).toBe(true);
    expect(isActive('/parts', '/partsx')).toBe(false);
  });
});
