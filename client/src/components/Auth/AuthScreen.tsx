import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { MIN_PASSWORD_LENGTH, authApi, type AuthStatus } from '@/services/auth';
import { AuthCard } from './AuthCard';
import { PasswordInput } from './PasswordInput';
import { authErrorMessage } from './authErrors';

interface AuthScreenProps {
  status: AuthStatus;
  onSignedIn: () => Promise<unknown>;
}

/** Sign in, or create the password the first time Prunerr is opened. */
export function AuthScreen({ status, onSignedIn }: AuthScreenProps) {
  const { t } = useTranslation('auth');
  const setup = status.setupRequired;

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (setup && password.length < MIN_PASSWORD_LENGTH) {
      setError(t('errors.tooShort', 'Use at least {{min}} characters.', { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (setup && password !== confirm) {
      setError(t('errors.mismatch', 'The passwords do not match.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (setup) await authApi.setup(password, code);
      else await authApi.login(password);
      await onSignedIn();
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={setup ? t('setup.title', 'Create a password') : t('login.title', 'Sign in')}>
      {setup && (
        <p className="mb-5 text-sm leading-relaxed text-surface-300">
          {t(
            'setup.body',
            'Prunerr needs a password before you can use it from here. Your library, rules and settings are unchanged.'
          )}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Gives password managers something to file the password under. */}
        <input type="text" name="username" autoComplete="username" value="prunerr" readOnly hidden />

        {setup && (
          <div className="space-y-2">
            <Input
              id="setup-code"
              label={t('setup.code', 'Setup code')}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              required
              className="min-h-[44px] font-mono"
            />
            <p className="text-xs leading-relaxed text-surface-400">
              {t('setup.codeHint', 'Printed in the Prunerr container log when it starts.')}
            </p>
          </div>
        )}

        <PasswordInput
          id="password"
          name="password"
          label={t('password', 'Password')}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete={setup ? 'new-password' : 'current-password'}
          autoFocus={!setup}
          required
        />

        {setup && (
          <PasswordInput
            id="confirm-password"
            label={t('confirmPassword', 'Repeat password')}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            required
          />
        )}

        {error && (
          <p role="alert" className="text-sm text-ruby-text">
            {error}
          </p>
        )}

        <Button type="submit" isLoading={busy} className="min-h-[44px] w-full">
          {setup ? t('setup.submit', 'Create password') : t('login.submit', 'Sign in')}
        </Button>
      </form>

      {!setup && (
        <p className="mt-5 text-xs leading-relaxed text-surface-400">
          {t(
            'login.forgot',
            'Forgot it? Set PRUNERR_PASSWORD on the Prunerr container and restart it to choose a new one.'
          )}
        </p>
      )}
    </AuthCard>
  );
}
