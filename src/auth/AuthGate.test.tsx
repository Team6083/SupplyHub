import { act, cleanup, render, screen } from '@testing-library/react';
import { ErrorResponse, OidcClient, User, type UserManager } from 'oidc-client-ts';
import { StrictMode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Provider } from '../components/ui/provider';
import i18n from '../i18n';
import { AppAuthProvider } from './AuthGate';
import { createUserManager } from './oidc';
import { createSession } from './session';

const config = {
  apis: { partbook: { baseUrl: 'https://partbook.example.org' } },
  oidc: { authority: 'https://sso.example.org/realms/example', clientId: 'supplyhub-web', scope: 'openid profile email' },
};

beforeAll(() => {
  void i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

const newManager = () => createUserManager(config, window.location.origin, '/');

/** A manager holding what a reload finds in storage. */
async function storedUser(expiresIn: number) {
  const manager = newManager();
  await manager.storeUser(new User({
    access_token: 'a1', refresh_token: 'r1', token_type: 'Bearer', expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    profile: { sub: 's', iss: 'i', aud: 'c', exp: 0, iat: 0 },
  }));
  return manager;
}

function mount(signinRedirect: () => Promise<void>, manager: UserManager = newManager()) {
  const session = createSession(manager, { storage: null });
  const redirect = vi.spyOn(manager, 'signinRedirect').mockImplementation(signinRedirect);
  render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <Provider>
          <AppAuthProvider manager={manager} session={session}>
            <p>secret app</p>
          </AppAuthProvider>
        </Provider>
      </I18nextProvider>
    </StrictMode>,
  );
  return { redirect };
}

const renewed = async () => ({
  access_token: 'a2', refresh_token: 'r2', token_type: 'Bearer', expires_at: Math.floor(Date.now() / 1000) + 300,
}) as Awaited<ReturnType<OidcClient['useRefreshToken']>>;
const invalidGrant = () => new ErrorResponse({ error: 'invalid_grant' });
/** Lets the promises of a renewal settle (memory storage, mocked token request). */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe('AppAuthProvider', () => {
  it('starts sign-in with the current route when there is no user', async () => {
    window.history.replaceState(null, '', '/parts/7?tab=review');
    const { redirect } = mount(async () => undefined);
    await act(async () => {});
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith({ state: { returnTo: '/parts/7?tab=review' } });
    expect(screen.getByText('Signing you in…')).toBeTruthy();
    expect(screen.queryByText('secret app')).toBeNull();
  });

  it('renders with a stored valid user, without a redirect', async () => {
    const refresh = vi.spyOn(OidcClient.prototype, 'useRefreshToken');
    const { redirect } = mount(async () => undefined, await storedUser(300));
    expect(await screen.findByText('secret app')).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('renews an expired stored user with its refresh token instead of redirecting', async () => {
    const refresh = vi.spyOn(OidcClient.prototype, 'useRefreshToken').mockImplementation(renewed);
    const { redirect } = mount(async () => undefined, await storedUser(-10));
    expect(await screen.findByText('secret app')).toBeTruthy();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('redirects exactly once when that renewal is refused', async () => {
    const refresh = vi.spyOn(OidcClient.prototype, 'useRefreshToken').mockRejectedValue(invalidGrant());
    const { redirect } = mount(async () => undefined, await storedUser(-10));
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('secret app')).toBeNull();
  });

  it('keeps the children mounted and does not redirect when a background renewal cannot reach the provider', async () => {
    const manager = await storedUser(300);
    const { redirect } = mount(async () => undefined, manager);
    const child = await screen.findByText('secret app');
    await act(() => manager.events._raiseSilentRenewError(new TypeError('Failed to fetch')));
    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByText('secret app')).toBe(child);
  });

  it('redirects exactly once when a background renewal is refused', async () => {
    const manager = await storedUser(300);
    const { redirect } = mount(async () => undefined, manager);
    await screen.findByText('secret app');
    await act(() => manager.events._raiseSilentRenewError(invalidGrant()));
    await act(() => manager.events._raiseSilentRenewError(invalidGrant()));
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it('waits on the status page after a reload without network, and recovers when back online', async () => {
    const refresh = vi.spyOn(OidcClient.prototype, 'useRefreshToken')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation(renewed);
    const { redirect } = mount(async () => undefined, await storedUser(-10));
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await settle();
    expect(screen.getByText('Signing you in…')).toBeTruthy();
    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByText('secret app')).toBeTruthy();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('redirects once when the retry reaches the provider and is refused', async () => {
    const refresh = vi.spyOn(OidcClient.prototype, 'useRefreshToken')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValue(invalidGrant());
    const { redirect } = mount(async () => undefined, await storedUser(-10));
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await settle();
    expect(redirect).not.toHaveBeenCalled();
    act(() => void window.dispatchEvent(new Event('online')));
    await vi.waitFor(() => expect(redirect).toHaveBeenCalledTimes(1));
    await settle();
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it('shows the sign-in error page when the identity provider is unreachable', async () => {
    mount(async () => {
      throw new Error('Failed to fetch discovery document');
    });
    await act(async () => {});
    expect(await screen.findByText('Sign-in failed')).toBeTruthy();
    expect(screen.getByText('Failed to fetch discovery document')).toBeTruthy();
  });
});
