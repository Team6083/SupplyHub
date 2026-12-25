import { useMemo } from 'react';
import { useApi } from '../context';
import { requests } from './client';

/** Typed requests to this backend (throws when it is not configured, see useApi). */
export function useHubApi() {
  const client = useApi('procurementHub');
  return useMemo(() => requests(client), [client]);
}
