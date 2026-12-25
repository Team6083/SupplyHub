import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { apiError, me, renderWithApi, renderWithHub } from '../test/fakeApi';
import { PurchasingGate, RoleGuard } from './PurchasingGate';

vi.mock('./AuthGate', () => ({ useSession: () => ({ logout: vi.fn() }) }));

beforeAll(() => i18n.changeLanguage('en'));

const gate = (
  <MemoryRouter>
    <PurchasingGate><p>inside</p></PurchasingGate>
  </MemoryRouter>
);
const guard = (
  <MemoryRouter>
    <RoleGuard allow={(a) => a.isPurchaser} description="Purchasers only."><p>inside</p></RoleGuard>
  </MemoryRouter>
);
const never = () => new Promise(() => undefined);

describe('PurchasingGate', () => {
  it('shows neither the page nor a refusal while /me is pending', () => {
    renderWithHub(gate, { 'GET /me': never });
    expect(screen.queryByText('inside')).toBeNull();
    expect(screen.queryByText('No access to purchasing')).toBeNull();
  });

  it('shows the page once granted', async () => {
    renderWithHub(gate, { 'GET /me': me() });
    expect(await screen.findByText('inside')).toBeTruthy();
  });

  it.each(['missing_role', 'forbidden'])('refuses a user denied with 403 %s', async (code) => {
    renderWithHub(gate, { 'GET /me': apiError(403, code) });
    expect(await screen.findByText('No access to purchasing')).toBeTruthy();
    expect(screen.queryByText('inside')).toBeNull();
  });

  it('refuses without any request when the deployment has no purchasing', async () => {
    const { calls } = renderWithApi(gate, { 'GET /me': me() });
    expect(await screen.findByText('No access to purchasing')).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('shows another failure with a retry that asks again', async () => {
    let up = false;
    renderWithHub(gate, { 'GET /me': () => (up ? me() : apiError(503, 'upstream_unavailable')) });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText('inside')).toBeNull();
    up = true;
    await act(async () => void fireEvent.click(retry));
    expect(await screen.findByText('inside')).toBeTruthy();
  });
});

describe('RoleGuard', () => {
  it('runs nothing inside while the roles are unknown', () => {
    renderWithHub(guard, { 'GET /me': never });
    expect(screen.queryByText('inside')).toBeNull();
    expect(screen.queryByText('Purchasers only.')).toBeNull();
  });

  it('shows the page to an allowed role', async () => {
    renderWithHub(guard, { 'GET /me': me({ isPurchaser: true }) });
    expect(await screen.findByText('inside')).toBeTruthy();
  });

  it('refuses another role, saying why', async () => {
    renderWithHub(guard, { 'GET /me': me() });
    expect(await screen.findByText('Purchasers only.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('inside')).toBeNull());
  });
});
