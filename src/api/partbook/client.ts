import { createApiClient, type SharedAuth } from '../client';
import { recordBuild } from '../builds';
import { setPartbookClient } from './mutator';

/** The partbook client: its own base URL (config.apis.partbook) over the shared token and renewal. */
export function createPartbookClient(baseUrl: string, auth: SharedAuth & { fetchImpl?: typeof fetch }) {
  const client = createApiClient({ ...auth, baseUrl, onResponse: (res) => recordBuild('partbook', res) });
  setPartbookClient(client);
  return client;
}
