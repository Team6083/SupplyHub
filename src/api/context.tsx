import { createContext, useContext } from 'react';
import type { ServiceName } from '../configSchema';
import type { ApiClient } from './client';

/** One client per backend service, keyed like `config.apis`. */
export type ApiClients = Record<ServiceName, ApiClient>;

export const ApiContext = createContext<ApiClients | null>(null);

/** The client of one backend. */
export function useApi(service: ServiceName): ApiClient {
  const clients = useContext(ApiContext);
  if (!clients) throw new Error('ApiContext missing');
  return clients[service];
}
