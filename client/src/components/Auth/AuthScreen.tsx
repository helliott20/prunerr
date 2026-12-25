import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { MIN_PASSWORD_LENGTH, authApi, type AuthStatus } from '@/services/auth';
import { AuthCard } from './AuthCard';
import { ChoiceCard } from './ChoiceCard';
import { PasswordForm } from './PasswordForm';
import { PasswordInput } from './PasswordInput';
import { TrustHint } from './TrustHint';
import { authErrorMessage } from './authErrors';

interface AuthScreenProps {
  status: AuthStatus;
  onSignedIn: () => Promise<unknown>;
}

/** Sign in, or create the password the first time Prunerr is opened. */
export function AuthScreen({ status, onSignedIn }: AuthScreenProps) {
  const { t } = useTranslation('auth');
  const setup = status.setupRequired;
  // Offered over Tailscale and the like, where Prunerr can't tell on its own.
  const trust = setup && status.setup?.trust?.networks.length ? status.setup.trust : null;
  // A hidden address can be anyone's, so that one is never picked in advance.
  const [trusting, setTrusting] = useState(trust !== null && !trust.kinds.includes('hidden'));

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const select = (next: boolean) => {
    setTrusting(next);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (setup && !trusting && password.length < MIN_PASSWORD_LENGTH) {
      setError(t('errors.tooShort', 'Use at least {{min}} characters.', { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (setup && !trusting && password !== confirm) {
      setError(t('errors.mismatch', 'The passwords do not match.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (trusting) await authApi.trustConnection();
      else if (setup) await authApi.setup(password);
      else await authApi.login(password);
      await onSignedIn();
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title={
        trust
          ? t('choice.title', 'Who needs a password?')
          : setup
            ? t('setup.title', 'Create a password')
            : t('login.title', 'Sign in')
      }
    >
      {setup && (
        <p className="mb-5 text-sm leading-relaxed text-surface-300">
          {trust
            ? t('setup.trustBody', 'Prunerr can delete media, so it asks people outside your network to sign in. Is this connection yours?')
            : t(
                'setup.body',
                'Prunerr needs a password before you can use it from here. Your library, rules and settings are unchanged.'
              )}
        </p>
      )}

      <PasswordForm id={setup ? 'create-password' : 'sign-in'} onSubmit={handleSubmit} className="space-y-4">

        {trust && (
          <fieldset className="space-y-3">
            <legend className="sr-only">{t('choice.title', 'Who needs a password?')}</legend>
            <ChoiceCard
              name="setup"
              value="trust"
              checked={trusting}
              onSelect={() => select(true)}
              label={t('setup.trust', 'Don’t ask for one here')}
              hint={<TrustHint trust={trust} />}
            />
            <ChoiceCard
              name="setup"
              value="password"
              checked={!trusting}
              onSelect={() => select(false)}
              label={t('setup.submit', 'Create password')}
              hint={t('setup.passwordHint', 'You sign in from here with it.')}
            />
          </fieldset>
        )}

        {setup ? (
          // Hidden rather than removed, so password managers keep track of them.
          <div hidden={trusting} className="space-y-4">
            <PasswordInput
              id="new-password"
              label={t('password', 'Password')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              disabled={trusting}
              required
            />
            <PasswordInput
              id="confirm-password"
              label={t('confirmPassword', 'Repeat password')}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              disabled={trusting}
              required
            />
          </div>
        ) : (
          <PasswordInput
            id="current-password"
            label={t('password', 'Password')}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            enterKeyHint="go"
            autoFocus
            required
          />
        )}

        {error && (
          <p role="alert" className="text-sm text-ruby-text">
            {error}
          </p>
        )}

        <Button type="submit" isLoading={busy} className="min-h-[44px] w-full">
          {trusting
            ? t('choice.submit', 'Continue')
            : setup
              ? t('setup.submit', 'Create password')
              : t('login.submit', 'Sign in')}
        </Button>
      </PasswordForm>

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
