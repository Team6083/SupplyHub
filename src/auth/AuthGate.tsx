import { Button, Code, Spinner } from '@chakra-ui/react';
import { StatusPage } from '@team6083/ui';
import type { User, UserManager } from 'oidc-client-ts';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthProvider, useAuth } from 'react-oidc-context';
import { withBase } from '../config';
import { isCallbackPath, isDefinitiveRenewError, returnToFromState } from './oidc';
import { signOut } from './signOut';
import type { Session } from './session';

/** Puts the browser back on the route sign-in started from, before the router mounts. */
function restoreRoute(user: User | undefined): void {
  window.history.replaceState(null, '', returnToFromState(user?.state));
}

/**
 * react-oidc-context provider plus a gate that renders children only with a signed-in user.
 * Router-agnostic: the return route travels in the OIDC state and is
 * restored with history.replaceState, so whichever router mounts afterwards reads it.
 */
export function AppAuthProvider({ manager, session, children }: { manager: UserManager; session: Session; children: ReactNode }) {
  return (
    <AuthProvider userManager={manager} skipSigninCallback={!isCallbackPath()} onSigninCallback={restoreRoute}>
      <AuthGate session={session}>{children}</AuthGate>
    </AuthProvider>
  );
}

function AuthGate({ session, children }: { session: Session; children: ReactNode }) {
  const { t } = useTranslation('auth');
  const auth = useAuth();
  const rejected = useSyncExternalStore(session.subscribe, session.isRejected);
  const [redirectError, setRedirectError] = useState<string | null>(null);
  const redirecting = useRef(false);

  // Once per page: StrictMode re-runs effects, and the renew-error event may fire as well.
  const startSignin = useCallback(() => {
    if (redirecting.current) return;
    redirecting.current = true;
    session.signinRedirect().catch((e: unknown) => {
      redirecting.current = false;
      setRedirectError(e instanceof Error ? e.message : String(e));
    });
  }, [session]);

  // A refused background renewal means the session is over: sign in again. One that could not reach the identity
  // provider is retried while the page stays as it is (isAuthenticated stays true, so the children stay mounted).
  useEffect(
    () =>
      auth.events.addSilentRenewError((e) => {
        if (isDefinitiveRenewError(e)) startSignin();
        else session.retryRenewal();
      }),
    [auth.events, session, startSignin],
  );

  useEffect(() => {
    const unsubscribe = [
      session.onRetryRefused(startSignin),
      auth.events.addUserLoaded(session.renewalSucceeded),
      auth.events.addUserUnloaded(session.stopRetrying),
    ];
    return () => {
      unsubscribe.forEach((u) => u());
      session.stopRetrying();
    };
  }, [auth.events, session, startSignin]);

  const needsSignin = !auth.isLoading && !auth.isAuthenticated && !auth.activeNavigator && !auth.error;
  useEffect(() => {
    if (!needsSignin) return;
    // After a reload the stored access token may have expired: the refresh token renews it without a redirect. A
    // successful renewal loads the user, which opens the gate. StrictMode's second run shares the one renewal.
    void session.renew().then(({ status }) => {
      if (status === 'refused') startSignin();
      else if (status === 'unreachable') session.retryRenewal(); // the sign-in status page stays meanwhile
    });
  }, [needsSignin, session, startSignin]);

  const callbackError = auth.error?.source === 'signinCallback' ? auth.error.message : null;
  const failure = callbackError ?? redirectError;
  if (failure !== null) {
    return (
      <StatusPage
        minH="100vh"
        title={t('callbackFailed.title')}
        description={t('callbackFailed.body')}
        actions={<Button size="sm" onClick={() => window.location.replace(withBase('/'))}>{t('callbackFailed.retry')}</Button>}
      >
        <Code display="block" whiteSpace="pre-wrap" wordBreak="break-word" textAlign="start" p="3" w="full">
          {failure}
        </Code>
      </StatusPage>
    );
  }
  if (rejected) {
    return (
      <StatusPage
        minH="100vh"
        title={t('sessionRejected.title')}
        description={t('sessionRejected.body')}
        // User-initiated, so it bypasses the redirect cooldown.
        actions={<Button size="sm" onClick={() => void session.signinRedirect()}>{t('sessionRejected.signIn')}</Button>}
      />
    );
  }
  if (!auth.isAuthenticated) {
    return (
      <StatusPage minH="100vh" icon={<Spinner />} title={t('signingIn')} />
    );
  }
  return <>{children}</>;
}

/** The signed-in user and sign-out, for components rendered inside the gate. */
export function useSession() {
  const auth = useAuth();
  if (!auth.user) throw new Error('useSession used outside the signed-in gate');
  return {
    user: auth.user,
    // post_logout_redirect_uri comes from the UserManager settings (the app root).
    logout: () => signOut(() => auth.signoutRedirect()),
  };
}
