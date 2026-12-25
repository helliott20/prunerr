import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { useToast } from '@/components/common/Toast';
import { PasswordInput } from '@/components/Auth/PasswordInput';
import { authErrorMessage } from '@/components/Auth/authErrors';
import { AUTH_STATUS_KEY, MIN_PASSWORD_LENGTH, authApi, type SignedInStatus } from '@/services/auth';
import { AccessForm } from './AccessForm';
import { SettingsCard } from './SettingsCard';

/** Who needs the password, and changing it. Acts immediately, not via the draft. */
export function PasswordCard() {
  const { t } = useTranslation('auth');
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const { data: status } = useQuery({
    queryKey: AUTH_STATUS_KEY,
    queryFn: authApi.status,
    staleTime: Infinity,
  });

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status?.authDisabled) {
    return (
      <SettingsCard className="px-[18px] py-4">
        <p className="text-[12.5px] leading-relaxed text-surface-400">
          {t(
            'settings.disabled',
            'Sign-in is turned off for this container by AUTH_DISABLED. Anyone who can reach Prunerr has full control of it.'
          )}
        </p>
      </SettingsCard>
    );
  }

  // Settings only open once signed in, when the server sends every field.
  if (!status?.authenticated) return null;
  const { passwordSet, passwordFromEnv, localAccess } = status;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (next.length < MIN_PASSWORD_LENGTH) {
      setError(t('errors.tooShort', 'Use at least {{min}} characters.', { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (passwordSet) {
        await authApi.changePassword(current, next);
        addToast({
          type: 'success',
          title: t('settings.changed', 'Password changed'),
          message: t('settings.changedHint', 'Every other browser has been signed out.'),
        });
      } else {
        await authApi.setup(next);
        await queryClient.invalidateQueries({ queryKey: AUTH_STATUS_KEY });
        addToast({ type: 'success', title: t('settings.created', 'Password created') });
      }
      setCurrent('');
      setNext('');
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await authApi.logout();
      await queryClient.invalidateQueries({ queryKey: AUTH_STATUS_KEY });
    } catch (err) {
      addToast({ type: 'error', title: authErrorMessage(err, t) });
    }
  };

  return (
    <SettingsCard className="flex flex-col gap-4 px-[18px] py-4">
      <AccessForm status={status as SignedInStatus} />

      <div className="border-t border-surface-700/50 pt-4">
        {passwordFromEnv ? (
          <p className="text-[12.5px] leading-relaxed text-surface-400">
            {t('settings.fromEnv', 'The password is set by PRUNERR_PASSWORD on the container. Change it there.')}
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <input type="text" name="username" autoComplete="username" value="prunerr" readOnly hidden />
            <div className="grid gap-4 sm:grid-cols-2">
              {passwordSet && (
                <PasswordInput
                  id="current-password"
                  label={t('settings.current', 'Current password')}
                  value={current}
                  onChange={(event) => setCurrent(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              )}
              <PasswordInput
                id="new-password"
                label={t('settings.new', 'New password')}
                value={next}
                onChange={(event) => setNext(event.target.value)}
                autoComplete="new-password"
                required
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-ruby-text">
                {error}
              </p>
            )}
            <Button type="submit" size="sm" isLoading={busy} className="min-h-[44px] w-full sm:w-auto sm:self-start">
              {passwordSet ? t('settings.change', 'Change password') : t('setup.submit', 'Create password')}
            </Button>
          </form>
        )}
      </div>

      {!localAccess && (
        <div className="flex flex-col gap-3 border-t border-surface-700/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12.5px] leading-relaxed text-surface-400">
            {t('settings.signOutHint', 'Signs out this browser only.')}
          </p>
          <Button variant="outline" size="sm" className="min-h-[44px] w-full sm:w-auto" onClick={handleSignOut}>
            {t('settings.signOut', 'Sign out')}
          </Button>
        </div>
      )}
    </SettingsCard>
  );
}
