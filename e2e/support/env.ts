/** Addresses of the e2e environment (e2e/docker-compose.yml). */
export const WEB_URL = 'http://localhost:18173';
/** Keycloak as seen from the test runner (the browser uses http://keycloak:18180). */
export const KEYCLOAK_URL = 'http://localhost:18180';
export const REALM = 'example';
/** partbook, called by the browser and by the tests' fixtures. */
export const PARTBOOK_URL = 'http://localhost:18090';

export const READY_URLS = [
  `${WEB_URL}/config.json`,
  'http://localhost:19092/readyz',
  `${KEYCLOAK_URL}/realms/${REALM}/.well-known/openid-configuration`,
];

export const PASSWORD = 'e2e-password';

/** Users of e2e/keycloak/realm-example.json. */
export const users = {
  /** partbook-api:maintainer. */
  maya: { username: 'maya', name: 'Maya Maintainer' },
  /** partbook-api:user: may use partbook but not change anything. */
  peter: { username: 'peter', name: 'Peter Plain' },
  /** No partbook role at all. */
  nora: { username: 'nora', name: 'Nora Norole' },
} as const;

export type UserKey = keyof typeof users;

/** Users signed in once by auth.setup.ts, so every test starts with an SSO session. */
export const SIGNED_IN_USERS: UserKey[] = ['maya', 'peter', 'nora'];

export const storageStatePath = (user: UserKey) => `e2e/.auth/${user}.json`;

/** A lowercase id unique to this run, for names that must not collide with earlier runs. */
export const runId = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
