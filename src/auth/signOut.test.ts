import { OidcClient, User } from 'oidc-client-ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUserManager } from './oidc';
import { signOut } from './signOut';
import { REDIRECT_AT_KEY } from './session';
import { createTabClaim, TabStorage } from './tabStorage';
import { fakeLocks } from '../test/fakeLocks';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('signOut', () => {
  it('removes the sign-in loop guard before redirecting and keeps other keys', async () => {
    sessionStorage.setItem(REDIRECT_AT_KEY, '123');
    sessionStorage.setItem('other', 'kept');
    const redirect = vi.fn(() => {
      expect(sessionStorage.getItem(REDIRECT_AT_KEY)).toBeNull();
      return Promise.resolve();
    });
    await signOut(redirect);
    expect(redirect).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('other')).toBe('kept');
  });

  it('leaves no tokens stored when the redirect fails, and still sends id_token_hint', async () => {
    const manager = createUserManager(
      { apis: { partbook: { baseUrl: 'https://partbook.example.org' } }, oidc: { authority: 'https://sso.example.org', clientId: 'c', scope: 'openid' } },
      'https://app.example.org',
      '/',
    );
    (manager.settings.userStore as unknown as { _store: unknown })._store = new TabStorage(createTabClaim(() => sessionStorage, () => fakeLocks()));
    await manager.storeUser(new User({ access_token: 'a', refresh_token: 'r', id_token: 'the-id-token', token_type: 'Bearer', profile: { sub: 's', iss: 'i', aud: 'c', exp: 0, iat: 0 } }));
    const stored = () => Object.keys(sessionStorage).filter((k) => k.startsWith('oidc.user:'));
    expect(stored()).toHaveLength(1);
    const request = vi.spyOn(OidcClient.prototype, 'createSignoutRequest').mockRejectedValue(new Error('unreachable'));
    await expect(signOut(() => manager.signoutRedirect())).rejects.toThrow('unreachable');
    expect(request.mock.calls[0]?.[0]?.id_token_hint).toBe('the-id-token');
    expect(stored()).toEqual([]);
  });

  it('still signs out when storage throws', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const redirect = vi.fn(() => Promise.resolve());
    await signOut(redirect);
    expect(redirect).toHaveBeenCalledOnce();
  });
});
