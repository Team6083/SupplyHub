import { ConfigError } from '@team6083/ui';
import { describe, expect, it } from 'vitest';
import { parseConfig, withBase } from './config';

const valid = {
  apis: { partbook: { baseUrl: 'https://partbook.example.org' } },
  oidc: { authority: 'https://sso.example.org/realms/example', clientId: 'supplyhub-web' },
};

describe('parseConfig', () => {
  it('accepts valid config and defaults scope', () => {
    const c = parseConfig(valid);
    expect(c.oidc.scope).toBe('openid profile email');
    expect(c.apis.partbook.baseUrl).toBe('https://partbook.example.org');
  });
  it('takes an optional organization name, trimmed, never empty', () => {
    expect(parseConfig(valid).orgName).toBeUndefined();
    expect(parseConfig({ ...valid, orgName: '  Example Robotics Club ' }).orgName).toBe('Example Robotics Club');
    expect(() => parseConfig({ ...valid, orgName: '  ' })).toThrow(ConfigError);
  });
  it('requires apis.partbook', () => {
    expect(() => parseConfig({ ...valid, apis: {} })).toThrow(ConfigError);
    expect(() => parseConfig({ oidc: valid.oidc })).toThrow(ConfigError);
  });
  it('accepts only known backends under apis', () => {
    expect(() => parseConfig({ ...valid, apis: { ...valid.apis, hub: { baseUrl: 'https://hub.example.org' } } })).toThrow(ConfigError);
    expect(() => parseConfig({ ...valid, apiBaseUrl: 'https://api.example.org' })).toThrow(ConfigError);
  });
  it('accepts http for local development but only an origin', () => {
    expect(parseConfig({ ...valid, apis: { partbook: { baseUrl: 'http://localhost:8081' } } }).apis.partbook.baseUrl).toBe('http://localhost:8081');
    for (const baseUrl of ['nope', 'https://partbook.example.org/api/v1', 'https://partbook.example.org/?a=1', 'https://u:p@partbook.example.org', 'ftp://partbook.example.org']) {
      expect(() => parseConfig({ ...valid, apis: { partbook: { baseUrl } } }), baseUrl).toThrow(ConfigError);
    }
  });
  it('rejects bad shapes', () => {
    expect(() => parseConfig({})).toThrow(ConfigError);
    expect(() => parseConfig({ ...valid, oidc: { authority: valid.oidc.authority, clientId: '' } })).toThrow(ConfigError);
  });
});

describe('withBase', () => {
  it('joins paths onto the base path', () => {
    expect(withBase('/auth/callback', '/')).toBe('/auth/callback');
    expect(withBase('/auth/callback', '/sub/')).toBe('/sub/auth/callback');
    expect(withBase('x', '/sub')).toBe('/sub/x');
  });
});

describe('parseConfig scope rules', () => {
  it('rejects offline_access and unknown keys', () => {
    expect(() => parseConfig({ ...valid, oidc: { ...valid.oidc, scope: 'openid offline_access' } })).toThrow(ConfigError);
    expect(() => parseConfig({ ...valid, typo: true })).toThrow(ConfigError);
  });
});

describe('parseConfig optional backends', () => {
  it('works without apis.procurementHub, and checks its origin when given', () => {
    expect(parseConfig(valid).apis.procurementHub).toBeUndefined();
    const hub = (baseUrl: string) => parseConfig({ ...valid, apis: { ...valid.apis, procurementHub: { baseUrl } } });
    expect(hub('https://hub.example.org').apis.procurementHub?.baseUrl).toBe('https://hub.example.org');
    expect(() => hub('https://hub.example.org/api/v1')).toThrow(ConfigError);
  });
});
