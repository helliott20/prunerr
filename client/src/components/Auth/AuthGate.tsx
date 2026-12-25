import { useCallback, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { AUTH_STATUS_KEY, SIGNED_OUT_EVENT, authApi, type SignedInStatus } from '@/services/auth';
import { AccessChoice } from './AccessChoice';
import { AuthScreen } from './AuthScreen';
import { SetupBlocked } from './SetupBlocked';

/** Renders the app once signed in, and the sign-in screen until then. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation('auth');
  const queryClient = useQueryClient();
  const { data: status, isError, isFetching, refetch } = useQuery({
    queryKey: AUTH_STATUS_KEY,
    queryFn: authApi.status,
    staleTime: Infinity,
  });

  // A session can end while the app is open: it expired, or the password was
  // changed in another browser.
  useEffect(() => {
    const handler = () => void queryClient.invalidateQueries({ queryKey: AUTH_STATUS_KEY });
    window.addEventListener(SIGNED_OUT_EVENT, handler);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, handler);
  }, [queryClient]);

  // Drop everything loaded while signed in, so it can't show after signing out.
  const signedIn = Boolean(status?.authenticated);
  useEffect(() => {
    if (status && !signedIn) {
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== AUTH_STATUS_KEY[0] });
    }
  }, [status, signedIn, queryClient]);

  const handleSignedIn = useCallback(() => refetch(), [refetch]);

  if (status) {
    if (status.setup && !status.setup.allowed) return <SetupBlocked setup={status.setup} onRetry={handleSignedIn} />;
    if (!signedIn) return <AuthScreen status={status} onSignedIn={handleSignedIn} />;
    if (status.choiceNeeded) return <AccessChoice status={status as SignedInStatus} onDone={handleSignedIn} />;
    return <>{children}</>;
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface-950 p-4 text-center">
      {isError && (
        <>
          <p role="alert" className="text-sm text-surface-300">
            {t('errors.unreachable', 'Prunerr is not responding. Check that it is running.')}
          </p>
          <Button variant="secondary" isLoading={isFetching} onClick={() => void refetch()}>
            {t('retry', 'Try again')}
          </Button>
        </>
      )}
    </main>
  );
}
