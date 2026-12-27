import { describe, expect, it } from 'vitest';
import { accountName, isActive, navLinks, type NavRoles } from './AppFrame';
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

describe('accountName', () => {
  const email = 'someone@example.org';

  it('puts a CJK family name first, without a space', () => {
    expect(accountName({ given_name: '小明', family_name: '王', name: '小明 王', email })).toBe('王小明');
  });
  it('shows the nickname when the user prefers it', () => {
    expect(accountName({ given_name: 'Ada', family_name: 'Example', nickname: 'Addie', name_preference: 'nickname' })).toBe('Addie');
  });
  it('follows an explicit name order', () => {
    expect(accountName({ given_name: 'Ada', family_name: 'Example', name_order_preference: 'family_given' })).toBe('Example Ada');
    expect(accountName({ given_name: '小明', family_name: '王', name_order_preference: 'given_family' })).toBe('小明王');
  });
  it('uses `name` when there are no name parts', () => {
    expect(accountName({ name: 'Ada Example', email })).toBe('Ada Example');
  });
  it('falls back to the email', () => {
    expect(accountName({ name: ' ', email })).toBe(email);
  });
  it('is empty when nothing is known, so the menu shows the unknown text', () => {
    expect(accountName({})).toBe('');
  });
  it('ignores claims of an unexpected type or value', () => {
    expect(accountName({ given_name: ['Ada'], nickname: 1, name_preference: 'nickname', email })).toBe(email);
    expect(accountName({ given_name: '小明', family_name: '王', name_order_preference: 'other' })).toBe('王小明');
  });
});
