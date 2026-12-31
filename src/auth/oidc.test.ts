import { ErrorResponse, ErrorTimeout, OidcClient, User } from 'oidc-client-ts';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config';
import {
  createUserManager, currentRoute, isCallbackPath, isDefinitiveRenewError, NoRefreshTokenError, returnToFromState, safeReturnTo,
  userManagerFor,
} from './oidc';
import { TabStorage } from './tabStorage';

const config: AppConfig = {
  apis: { partbook: { baseUrl: 'https://partbook.example.org' } },
  oidc: { authority: 'https://sso.example.org/realms/example', clientId: 'supplyhub-web', scope: 'openid profile email' },
};

describe('createUserManager', () => {
  it('configures a per-tab, refresh-token-only code flow client', () => {
    const s = createUserManager(config, 'https://app.example.org', '/').settings;
    expect(s.client_id).toBe('supplyhub-web');
    expect(s.response_type).toBe('code');
    expect(s.scope).toBe('openid profile email');
    expect(s.redirect_uri).toBe('https://app.example.org/auth/callback');
    expect(s.post_logout_redirect_uri).toBe('https://app.example.org/');
    expect(s.automaticSilentRenew).toBe(true);
    expect(s.disablePKCE).toBe(false);
    expect((s.userStore as unknown as { _store: unknown })._store).toBeInstanceOf(TabStorage);
  });

  it('keeps one manager per config, so only one renews', () => {
    expect(userManagerFor(config)).toBe(userManagerFor(config));
  });

  it('puts the callback and logout targets under the base path', () => {
    const s = createUserManager(config, 'https://app.example.org', '/sub/').settings;
    expect(s.redirect_uri).toBe('https://app.example.org/sub/auth/callback');
    expect(s.post_logout_redirect_uri).toBe('https://app.example.org/sub/');
  });

  it('builds a PKCE S256 authorization request carrying the return route in state', async () => {
    const { settings } = createUserManager(config, 'https://app.example.org', '/');
    const client = new OidcClient({
      ...settings,
      metadata: { issuer: config.oidc.authority, authorization_endpoint: 'https://sso.example.org/auth' },
    });
    const req = await client.createSigninRequest({ state: { returnTo: '/parts?x=1' } });
    const url = new URL(req.url);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('scope')).toBe('openid profile email');
    expect(req.state.data).toEqual({ returnTo: '/parts?x=1' });
  });
});

describe('silent renew', () => {
  it('refuses the iframe fallback when there is no refresh token', async () => {
    const manager = createUserManager(config, 'https://app.example.org', '/');
    await manager.storeUser(new User({ access_token: 'a', token_type: 'Bearer', profile: { sub: 's', iss: 'i', aud: 'c', exp: 0, iat: 0 } }));
    await expect(manager.signinSilent()).rejects.toThrow(/refresh token/);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('shares one request between concurrent renewals, so the refresh token is spent once', async () => {
    const manager = createUserManager(config, 'https://app.example.org', '/');
    await manager.storeUser(new User({
      access_token: 'a1', refresh_token: 'r1', token_type: 'Bearer', profile: { sub: 's', iss: 'i', aud: 'c', exp: 0, iat: 0 },
    }));
    const refresh = vi.spyOn(OidcClient.prototype, 'useRefreshToken').mockImplementation(async () => ({
      access_token: 'a2', refresh_token: 'r2', token_type: 'Bearer',
    }) as Awaited<ReturnType<OidcClient['useRefreshToken']>>);
    const [a, b] = await Promise.all([manager.signinSilent(), manager.signinSilent()]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    await manager.signinSilent();
    expect(refresh).toHaveBeenCalledTimes(2);
    refresh.mockRestore();
  });
});

describe('isDefinitiveRenewError', () => {
  it.each<[string, unknown, boolean]>([
    ['no refresh token', new NoRefreshTokenError('x'), true],
    ['invalid_grant', new ErrorResponse({ error: 'invalid_grant' }), true],
    ['invalid_client', new ErrorResponse({ error: 'invalid_client' }), true],
    ['server_error', new ErrorResponse({ error: 'server_error' }), false],
    ['temporarily_unavailable', new ErrorResponse({ error: 'temporarily_unavailable' }), false],
    ['unknown_error', new ErrorResponse({ error: 'unknown_error' }), false],
    ['no network', new TypeError('Failed to fetch'), false],
    ['a timeout', new ErrorTimeout('Network timed out'), false],
    ['a 5xx without an OAuth error', new Error('Bad Gateway (502)'), false],
    ["a proxy's page", new Error('Invalid response Content-Type: text/html'), false],
  ])('%s', (_name, error, definitive) => {
    expect(isDefinitiveRenewError(error)).toBe(definitive);
  });
});

describe('return route', () => {
  it('captures path, query and hash', () => {
    expect(currentRoute({ pathname: '/parts/1', search: '?tab=items', hash: '#x' })).toBe('/parts/1?tab=items#x');
  });
  it.each([
    ['/parts/1?tab=items', '/', '/parts/1?tab=items'],
    ['//evil.example.org', '/', '/'],
    ['https://evil.example.org/', '/', '/'],
    ['/\\evil.example.org', '/', '/'],
    ['/auth/callback?code=1', '/', '/'],
    [42, '/', '/'],
    ['/sub/teams/a', '/sub/', '/sub/teams/a'],
    ['/sub', '/sub/', '/sub'],
    ['/other', '/sub/', '/sub/'],
    ['/sub/auth/callback', '/sub/', '/sub/'],
  ])('safeReturnTo(%j) with base %s -> %s', (value, base, want) => {
    expect(safeReturnTo(value, base)).toBe(want);
  });
  it('reads returnTo from the OIDC state', () => {
    expect(returnToFromState({ returnTo: '/reports' }, '/')).toBe('/reports');
    expect(returnToFromState(undefined, '/')).toBe('/');
  });
  it('recognises the callback path', () => {
    expect(isCallbackPath('/auth/callback', '/')).toBe(true);
    expect(isCallbackPath('/sub/auth/callback', '/sub/')).toBe(true);
    expect(isCallbackPath('/auth/callback', '/sub/')).toBe(false);
  });
});
