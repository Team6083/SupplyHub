import { createContext, useContext } from 'react';
import type { ServiceName } from '../configSchema';
import type { ApiClient } from './client';

/** One client per configured backend, keyed like `config.apis`; an optional backend that is left out has none. */
export type ApiClients = Partial<Record<ServiceName, ApiClient>>;

export const ApiContext = createContext<ApiClients | null>(null);

/** The client of a backend, or undefined when this deployment does not configure it. */
export function useOptionalApi(service: ServiceName): ApiClient | undefined {
  const clients = useContext(ApiContext);
  if (!clients) throw new Error('ApiContext missing');
  return clients[service];
}

/** The client of one backend; only for code that runs when that backend is available (see useBackendAccess). */
export function useApi(service: ServiceName): ApiClient {
  const client = useOptionalApi(service);
  if (!client) throw new Error(`the ${service} backend is not configured`);
  return client;
}
