import { createApiClient, type SharedAuth } from '../client';
import { recordBuild } from '../builds';
import { setScantallyClient } from './mutator';

/**
 * The ScanTally client: its own base URL (config.apis.scantally) over the shared token and renewal. This backend is an
 * optional helper, and a deployment can easily give it a token it refuses (the audience is missing, for one), so a 401
 * that survives the renewal never starts a new sign-in: the request just fails and the feature shows the error.
 */
export function createScantallyClient(baseUrl: string, auth: SharedAuth & { fetchImpl?: typeof fetch }) {
  const client = createApiClient({ ...auth, onAuthFailure: () => undefined, onRenewUnreachable: undefined, baseUrl, onResponse: (res) => recordBuild('scantally', res) });
  setScantallyClient(client);
  return client;
}
