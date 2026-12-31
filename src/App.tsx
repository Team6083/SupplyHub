import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { RouterProvider } from 'react-router';
import { ApiContext, type ApiClients } from './api/context';
import { createPartbookClient } from './api/partbook/client';
import { createProcurementHubClient } from './api/procurementHub/client';
import { createQueryClient } from './api/queryClient';
import { createScantallyClient } from './api/scantally/client';
import { AppAuthProvider } from './auth/AuthGate';
import { userManagerFor } from './auth/oidc';
import { createSession } from './auth/session';
import { useRuntimeConfig } from './config';
import { createAppRouter } from './router';

function AuthedApp() {
  const router = useMemo(() => createAppRouter(), []); // created after the callback restored the route
  return <RouterProvider router={router} />;
}

/** The OIDC session, one API client per backend over the shared token, and the query cache. */
export function App() {
  const config = useRuntimeConfig();
  const manager = useMemo(() => userManagerFor(config), [config]);
  const session = useMemo(() => createSession(manager), [manager]);
  const queryClient = useMemo(() => createQueryClient(), []);
  const apis = useMemo<ApiClients>(() => {
    const auth = {
      getToken: session.getToken,
      renew: session.renew,
      onRenewUnreachable: session.retryRenewal,
      onAuthFailure: session.onAuthFailure,
    };
    const { partbook, procurementHub, scantally } = config.apis;
    return {
      partbook: createPartbookClient(partbook.baseUrl, auth),
      procurementHub: procurementHub && createProcurementHubClient(procurementHub.baseUrl, auth),
      scantally: scantally && createScantallyClient(scantally.baseUrl, auth),
    };
  }, [config, session]);
  // Requests refused while the identity provider could not be reached have failed: ask again once it answered.
  useEffect(
    () => session.onRecovered(() => void queryClient.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' })),
    [session, queryClient],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ApiContext.Provider value={apis}>
        <AppAuthProvider manager={manager} session={session}>
          <AuthedApp />
        </AppAuthProvider>
      </ApiContext.Provider>
    </QueryClientProvider>
  );
}
