import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, useReducedMotion } from 'framer-motion';
import { Scissors } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { MIN_PASSWORD_LENGTH, authApi, type AuthStatus } from '@/services/auth';
import { PasswordInput } from './PasswordInput';
import { authErrorMessage } from './authErrors';

interface AuthScreenProps {
  status: AuthStatus;
  onSignedIn: () => Promise<unknown>;
}

/** Sign in, or create the password the first time Prunerr is opened. */
export function AuthScreen({ status, onSignedIn }: AuthScreenProps) {
  const { t } = useTranslation('auth');
  const reduce = useReducedMotion();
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
      if (setup) await authApi.setup(password, status.setupCodeRequired ? code : undefined);
      else await authApi.login(password);
      await onSignedIn();
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-950 p-4">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
        className="card w-full max-w-sm p-6 sm:p-8"
      >
        <div className="mb-6 flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent-500 to-accent-600 shadow-lg shadow-accent-500/20">
            <Scissors className="h-6 w-6 text-amber-950" aria-hidden />
          </div>
          <div>
            <p className="text-sm font-medium text-surface-400">Prunerr</p>
            <h1 className="font-display text-xl font-bold tracking-tight text-surface-50">
              {setup ? t('setup.title', 'Create a password') : t('login.title', 'Sign in')}
            </h1>
          </div>
        </div>

        {setup && (
          <p className="mb-5 text-sm leading-relaxed text-surface-300">
            {t(
              'setup.body',
              'Prunerr can delete media, so it now needs a password. Your library, rules and settings are unchanged.'
            )}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Gives password managers something to file the password under. */}
          <input type="text" name="username" autoComplete="username" value="prunerr" readOnly hidden />

          {setup && status.setupCodeRequired && (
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
            autoFocus={!(setup && status.setupCodeRequired)}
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
      </motion.div>
    </main>
  );
}
