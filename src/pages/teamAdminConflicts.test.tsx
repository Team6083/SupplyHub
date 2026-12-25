import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import { useTeam } from '../api/procurementHub/teams';
import type { RoleMapping, Team, Vendor } from '../api/procurementHub/types';
import { TeamContext } from '../features/teams/TeamContext';
import { NameConflictsNotice } from '../features/vendors/NameConflictsNotice';
import { VendorModal } from '../features/vendors/VendorModal';
import i18n from '../i18n';
import { chooseMenuItem, closeMenu, openRowMenu, rowWith } from '../test/dataTable';
import { apiError, me, member, renderWithHub, team, type Routes } from '../test/fakeApi';
import { ReferenceRatesPage } from './ReferenceRatesPage';
import { RoleMappingsPage } from './RoleMappingsPage';
import { SubgroupsSettings } from './settings/SubgroupsSettings';
import { TeamMembersPage } from './TeamMembersPage';

/*
 * Every write on an existing record in the team and admin pages: a 412 locks it, what was typed is kept, Load latest
 * replaces it, and the next write sends the new version.
 */

beforeAll(() => i18n.changeLanguage('en'));

const click = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const type = (el: HTMLElement, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));
const button = (name: string | RegExp, scope: HTMLElement = document.body) => within(scope).getByRole('button', { name }) as HTMLButtonElement;
const conflictText = 'This was changed by someone else.';

/** Presses Load latest in the alert and waits for the lock to go. */
async function loadLatest(scope: HTMLElement = document.body) {
  await click(await within(scope).findByRole('button', { name: 'Load latest' }));
  await waitFor(() => expect(screen.queryByText(conflictText)).toBeNull());
}

/** A record on the server: writes with another version answer 412, the others bump it. */
function record<T extends { version: number }>(initial: T) {
  const sent: (string | undefined)[] = [];
  const server = {
    current: initial,
    sent,
    /** Someone else saves. */
    change: (over: Partial<T>) => {
      server.current = { ...server.current, ...over, version: server.current.version + 1 };
    },
    write: (apply: (body: unknown) => Partial<T> = () => ({})) => (body: unknown, _url: URL, headers: Record<string, string>) => {
      sent.push(headers['if-match']);
      if (headers['if-match'] !== `"${server.current.version}"`) return apiError(412, 'version_conflict');
      server.change(apply(body));
      return server.current;
    },
  };
  return server;
}

/** The team context as TeamShell provides it: from the query, so it follows refetches. */
function TeamCtx({ children }: { children: ReactNode }) {
  const full = useTeam('t1').data as Team | undefined;
  if (!full) return null;
  return (
    <TeamContext.Provider value={{ teamId: 't1', slug: full.slug, team: full, full, canAdmin: true, isMember: true }}>
      {children}
    </TeamContext.Provider>
  );
}

const render = (ui: ReactNode, routes: Routes) => renderWithHub(<MemoryRouter>{ui}</MemoryRouter>, routes);

async function subgroups({ active = true } = {}) {
  const server = record(team({ subgroups: team().subgroups.map((g) => ({ ...g, active })) }));
  const api = render(<TeamCtx><SubgroupsSettings /></TeamCtx>, {
    'GET /me': me(),
    'GET /teams/t1': () => server.current,
    'PATCH /teams/t1/subgroups/g1': server.write(),
  });
  await screen.findByText('Electrical');
  return { server, ...api };
}

describe('subgroup writes', () => {
  it('edit: a 412 locks, keeps the input, and Load latest replaces it', async () => {
    const { server } = await subgroups();
    await openRowMenu(rowWith('Mechanical'));
    await chooseMenuItem('Edit');
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByRole('textbox', { name: /Subgroup name/ }) as HTMLInputElement;
    await type(name, 'Mine');
    server.change({ subgroups: server.current.subgroups.map((g) => (g.id === 'g1' ? { ...g, name: 'Theirs' } : g)) });
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(name.value).toBe('Mine');
    expect(button('Save', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    expect(name.value).toBe('Theirs');
    await click(button('Save', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"3"', '"4"']));
  });

  it('add: a 412 keeps what was typed and Load latest takes the new team version', async () => {
    const server = record(team());
    const { SectionLayout } = await import('../components/SectionLayout');
    render(
      <TeamCtx><SectionLayout title="Team" tabs={[]}><SubgroupsSettings /></SectionLayout></TeamCtx>,
      { 'GET /me': me(), 'GET /teams/t1': () => server.current, 'POST /teams/t1/subgroups': server.write() },
    );
    await click(await screen.findByRole('button', { name: 'Add subgroup' }));
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByRole('textbox', { name: /Subgroup name/ }) as HTMLInputElement;
    await type(name, 'Software');
    server.change({});
    await click(button('Add subgroup', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Add subgroup', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    expect(name.value).toBe('Software');
    await click(button('Add subgroup', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"3"', '"4"']));
  });

  it('activate: a 412 withdraws the action until Load latest', async () => {
    const { server } = await subgroups({ active: false });
    server.change({});
    await openRowMenu(rowWith('Mechanical'));
    await chooseMenuItem('Activate');
    await screen.findByText(conflictText);
    expect(await openRowMenu(rowWith('Mechanical'))).toEqual(['Edit']);
    await closeMenu();
    await loadLatest();
    await openRowMenu(rowWith('Mechanical'));
    await chooseMenuItem('Activate');
    await waitFor(() => expect(server.sent).toEqual(['"3"', '"4"']));
  });

  it('deactivate: Load latest closes the confirmation when someone else already did it', async () => {
    const { server } = await subgroups();
    await openRowMenu(rowWith('Mechanical'));
    await chooseMenuItem('Deactivate');
    const dialog = await screen.findByRole('dialog');
    server.change({ subgroups: server.current.subgroups.map((g) => ({ ...g, active: false })) });
    await click(button('Deactivate', dialog));
    await click(await within(dialog).findByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(screen.queryByRole('dialog')?.dataset.state ?? 'closed').toBe('closed'));
    expect(server.sent).toEqual(['"3"']);
  });

  it('deactivate: a 412 locks the confirmation, Load latest sends the new version', async () => {
    const { server } = await subgroups();
    await openRowMenu(rowWith('Mechanical'));
    await chooseMenuItem('Deactivate');
    const dialog = await screen.findByRole('dialog');
    server.change({});
    await click(button('Deactivate', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Deactivate', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    await click(button('Deactivate', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"3"', '"4"']));
  });

  it('closing the dialog releases the lock', async () => {
    const { server } = await subgroups();
    await openRowMenu(rowWith('Mechanical'));
    await chooseMenuItem('Deactivate');
    const dialog = await screen.findByRole('dialog');
    server.change({});
    await click(button('Deactivate', dialog));
    await within(dialog).findByText(conflictText);
    await click(button('Cancel', dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')?.dataset.state ?? 'closed').toBe('closed'));
    await openRowMenu(rowWith('Mechanical'));
    await chooseMenuItem('Deactivate');
    expect(button('Deactivate', await screen.findByRole('dialog')).disabled).toBe(false);
  });
});

async function members(over: { ssoRole?: 'member' } = {}) {
  const server = record({ ...member('u2', 'Bob'), ...over });
  const api = render(<TeamCtx><TeamMembersPage /></TeamCtx>, {
    'GET /me': me(),
    'GET /teams/t1': team(),
    'GET /teams/t1/members': () => ({ items: [server.current], nextCursor: null }),
    'PATCH /teams/t1/members/u2': server.write(),
    'DELETE /teams/t1/members/u2': server.write(),
  });
  await screen.findByText('Bob');
  return { server, ...api };
}

describe('member writes', () => {
  it('edit: a 412 locks, and Load latest replaces the choice', async () => {
    const { server, calls } = await members();
    await openRowMenu(rowWith('Bob'));
    await chooseMenuItem('Set manual role');
    const dialog = await screen.findByRole('dialog');
    server.change({ manualRole: 'admin' });
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Save', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    await click(button('Save', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ manualRole: 'member' }, { manualRole: 'admin' }]);
  });

  it('a row action: a 412 withdraws it until Load latest', async () => {
    // Clearing a manual role is offered when a role from the identity provider remains.
    const { server } = await members({ ssoRole: 'member' });
    server.change({});
    await openRowMenu(rowWith('Bob'));
    await chooseMenuItem('Clear manual role');
    await screen.findByText(conflictText);
    expect(await openRowMenu(rowWith('Bob'))).not.toContain('Clear manual role');
    await closeMenu();
    await loadLatest();
    await openRowMenu(rowWith('Bob'));
    await chooseMenuItem('Clear manual role');
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });

  it('remove: a 412 locks the confirmation, Load latest sends the new version', async () => {
    const { server } = await members();
    await openRowMenu(rowWith('Bob'));
    await chooseMenuItem('Remove');
    const dialog = await screen.findByRole('dialog');
    server.change({});
    await click(button('Remove', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Remove', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    await click(button('Remove', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });
});

const meta = { baseCurrency: 'TWD', supportedCurrencies: ['TWD', 'USD'] };
const rate = { currency: 'USD', rateToBase: '30', updatedAt: '2026-01-01T00:00:00Z', version: 1 };

async function rates(initial: typeof rate | null) {
  const server = record(initial ?? { ...rate, version: 0 });
  let exists = !!initial;
  const api = render(<ReferenceRatesPage />, {
    'GET /me': me({ isSystemAdmin: true }),
    'GET /meta': meta,
    'GET /reference-rates': () => ({ items: exists ? [server.current] : [], nextCursor: null }),
    'PUT /reference-rates/USD': (body: unknown, url: URL, headers: Record<string, string>) => {
      if (headers['if-none-match'] === '*' && exists) {
        server.sent.push('*');
        return apiError(412, 'version_conflict');
      }
      return server.write(() => body as object)(body, url, headers);
    },
    'DELETE /reference-rates/USD': server.write(),
  });
  await screen.findByRole('row', { name: /USD/ });
  const create = () => {
    exists = true;
    server.change({ rateToBase: '33' });
  };
  return { server, create, ...api };
}

describe('reference rate writes', () => {
  it('replace: a 412 locks, keeps the input, and Load latest replaces it', async () => {
    const { server } = await rates(rate);
    await openRowMenu(rowWith('USD'));
    await chooseMenuItem('Edit rate');
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('textbox') as HTMLInputElement;
    await type(input, '31');
    server.change({ rateToBase: '32' });
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(input.value).toBe('31');
    expect(button('Save', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    expect(input.value).toBe('32');
    await click(button('Save', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });

  it('set: when someone else set it meanwhile, it locks until Load latest and then replaces theirs by version', async () => {
    const { server, create } = await rates(null);
    await openRowMenu(rowWith('USD'));
    await chooseMenuItem('Set rate');
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('textbox') as HTMLInputElement;
    await type(input, '31');
    create();
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Save', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    expect(input.value).toBe('33');
    await click(button('Save', dialog));
    await waitFor(() => expect(server.sent).toEqual(['*', '"1"']));
  });

  it('delete: a 412 locks the confirmation, Load latest sends the new version', async () => {
    const { server } = await rates(rate);
    await openRowMenu(rowWith('USD'));
    await chooseMenuItem('Delete rate');
    const dialog = await screen.findByRole('dialog');
    server.change({});
    await click(button('Delete', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Delete', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    await click(button('Delete', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });
});

const rule: RoleMapping = {
  id: 'r1', claim: 'groups', pattern: '/teams/a', team: 'robotics', role: 'member', enabled: true, description: 'Old', subgroup: '', managed: false,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', version: 1,
} as RoleMapping;

async function mappings() {
  const server = record(rule);
  const api = render(<RoleMappingsPage />, {
    'GET /admin/role-mappings': () => ({ items: [server.current], nextCursor: null }),
    'PUT /admin/role-mappings/r1': server.write(),
    'DELETE /admin/role-mappings/r1': server.write(),
  });
  await screen.findByText('/teams/a');
  return { server, ...api };
}

describe('role mapping writes', () => {
  it('edit: a 412 locks, keeps the input, and Load latest replaces it', async () => {
    const { server } = await mappings();
    await openRowMenu(rowWith('/teams/a'));
    await chooseMenuItem('Edit');
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('textbox', { name: 'Description' }) as HTMLTextAreaElement;
    await type(input, 'Mine');
    server.change({ description: 'Theirs' });
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(input.value).toBe('Mine');
    expect(button('Save', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    expect(input.value).toBe('Theirs');
    await click(button('Save', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });

  it('delete: a 412 locks the confirmation, Load latest sends the new version', async () => {
    const { server } = await mappings();
    await openRowMenu(rowWith('/teams/a'));
    await chooseMenuItem('Delete');
    const dialog = await screen.findByRole('dialog');
    server.change({});
    await click(button('Delete', dialog));
    await within(dialog).findByText(conflictText);
    expect(button('Delete', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    await click(button('Delete', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });
});

const vendor = {
  id: 'v1', name: 'Acme', aliases: [], defaultCurrency: 'TWD', website: '', notes: '', active: true, partbookCompanyId: null, version: 1,
} as unknown as Vendor;

describe('vendor writes', () => {
  it('edit: a 412 locks, keeps the input, and Load latest replaces it', async () => {
    const server = record(vendor);
    render(<VendorModal open vendor={vendor} onClose={() => undefined} />, {
      'GET /meta': meta,
      'GET /vendors': () => ({ items: [server.current], nextCursor: null }),
      'PUT /vendors/v1': server.write(),
    });
    const dialog = await screen.findByRole('dialog');
    const notes = within(dialog).getByRole('textbox', { name: 'Notes' }) as HTMLTextAreaElement;
    await type(notes, 'Mine');
    server.change({ notes: 'Theirs' });
    await click(button('Save', dialog));
    await within(dialog).findByText(conflictText);
    expect(notes.value).toBe('Mine');
    expect(button('Save', dialog).disabled).toBe(true);
    await loadLatest(dialog);
    expect(notes.value).toBe('Theirs');
    await click(button('Save', dialog));
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });

  it('linking a company: a 412 locks the button until Load latest', async () => {
    const server = record(vendor);
    render(<NameConflictsNotice />, {
      'GET /partbook/name-conflicts': { items: [{ id: 'c1', name: 'Acme Inc', website: '', vendorId: 'v1', vendorName: 'Acme' }] },
      'GET /vendors': () => ({ items: [server.current], nextCursor: null }),
      'PUT /vendors/v1': server.write(),
    });
    await click(await screen.findByRole('button', { name: 'Review' }));
    const dialog = await screen.findByRole('dialog');
    const link = () => button('Link to Acme', dialog);
    await waitFor(() => expect(link().disabled).toBe(false));
    server.change({});
    await click(link());
    await within(dialog).findByText(conflictText);
    expect(link().disabled).toBe(true);
    await loadLatest(dialog);
    await click(link());
    await waitFor(() => expect(server.sent).toEqual(['"1"', '"2"']));
  });
});
