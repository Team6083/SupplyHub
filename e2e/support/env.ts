/** Addresses of the e2e environment (e2e/docker-compose.yml). */
export const WEB_URL = 'http://localhost:18173';
/** Keycloak as seen from the test runner (the browser uses http://keycloak:18180). */
export const KEYCLOAK_URL = 'http://localhost:18180';
export const REALM = 'example';
/** partbook, called by the browser and by the tests' fixtures. */
export const PARTBOOK_URL = 'http://localhost:18090';
/** procurement-hub, called by the browser and by the tests' fixtures. */
export const API_URL = 'http://localhost:18080';
/** ScanTally has no server here: the tests answer the browser's requests to this origin themselves. */
export const SCANTALLY_URL = 'http://localhost:18070';

export const READY_URLS = [
  `${WEB_URL}/config.json`,
  'http://localhost:19090/readyz',
  'http://localhost:19092/readyz',
  `${KEYCLOAK_URL}/realms/${REALM}/.well-known/openid-configuration`,
];

export const PASSWORD = 'e2e-password';

/** Users of e2e/keycloak/realm-example.json. Unless said otherwise a user has a role of one backend only. */
export const users = {
  /** partbook-api:maintainer; no access to purchasing. */
  maya: { username: 'maya', name: 'Maya Maintainer' },
  /** partbook-api:user: may use partbook but not change anything; no access to purchasing. */
  peter: { username: 'peter', name: 'Peter Plain' },
  /** No role of either backend. */
  nora: { username: 'nora', name: 'Nora Norole' },
  /** procurement-hub-api:admin (system admin), and partbook-api:user. */
  sysadmin: { username: 'sysadmin', name: 'Sam Sysadmin' },
  /** May use purchasing; made first team admin by the tests. */
  tara: { username: 'tara', name: 'Tara Teamadmin' },
  /** Purchasing only, like bob, carol, oscar and rita: no access to the catalog. */
  alice: { username: 'alice', name: 'Alice Member' },
  bob: { username: 'bob', name: 'Bob Member' },
  carol: { username: 'carol', name: 'Carol Reviewer' },
  /** May use purchasing but is never a member of the tests' teams. */
  oscar: { username: 'oscar', name: 'Oscar Outsider' },
  /** procurement-hub-api:purchaser, and partbook-api:user. */
  pat: { username: 'pat', name: 'Pat Purchaser' },
  /** procurement-hub-api:purchaser, and partbook-api:maintainer: may add a vendor to the company list. */
  olga: { username: 'olga', name: 'Olga Operator' },
  /** procurement-hub-api:receiver. */
  rita: { username: 'rita', name: 'Rita Receiver' },
} as const;

export type UserKey = keyof typeof users;

/** Users signed in once by auth.setup.ts, so they exist in procurement-hub and have an SSO session. */
export const SIGNED_IN_USERS: UserKey[] = ['maya', 'peter', 'nora', 'sysadmin', 'tara', 'alice', 'bob', 'carol', 'oscar', 'pat', 'olga', 'rita'];

export const storageStatePath = (user: UserKey) => `e2e/.auth/${user}.json`;

/** A lowercase id unique to this run, for names that must not collide with earlier runs. */
export const runId = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
