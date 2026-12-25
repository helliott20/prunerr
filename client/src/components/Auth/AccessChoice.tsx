import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { cn } from '@/lib/utils';
import { MIN_PASSWORD_LENGTH, authApi, type SignedInStatus } from '@/services/auth';
import { AuthCard } from './AuthCard';
import { EnvLines } from './EnvLines';
import { PasswordInput } from './PasswordInput';
import { authErrorMessage } from './authErrors';

type Mode = SignedInStatus['access']['mode'];

/** Asked once, the first time Prunerr is opened: who needs the password. */
export function AccessChoice({ status, onDone }: { status: SignedInStatus; onDone: () => Promise<unknown> }) {
  const { t } = useTranslation('auth');
  const [mode, setMode] = useState<Mode>('local');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Kept apart from the status, in case saving the choice fails after this.
  const [created, setCreated] = useState(status.passwordSet);
  const needsPassword = mode === 'always' && !created;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (needsPassword && password.length < MIN_PASSWORD_LENGTH) {
      setError(t('errors.tooShort', 'Use at least {{min}} characters.', { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (needsPassword && password !== confirm) {
      setError(t('errors.mismatch', 'The passwords do not match.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (needsPassword) {
        await authApi.setup(password);
        setCreated(true);
      }
      await authApi.setAccess({ mode, networks: status.access.networks });
      await onDone();
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const options: Array<{ value: Mode; label: string; hint: string }> = [
    {
      value: 'local',
      label: t('choice.local', 'Only people outside my network'),
      hint: t(
        'choice.localHint',
        'Devices on your network open Prunerr without one. They can delete media, change settings and see your service keys.'
      ),
    },
    {
      value: 'always',
      label: t('choice.always', 'Everyone'),
      hint: t('choice.alwaysHint', 'Every browser has to sign in, at home too.'),
    },
  ];

  return (
    <AuthCard title={t('choice.title', 'Who needs a password?')}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <input type="text" name="username" autoComplete="username" value="prunerr" readOnly hidden />
        <fieldset className="space-y-3">
          <legend className="mb-4 text-sm leading-relaxed text-surface-300">
            {t('choice.body', 'Prunerr can delete media, so people outside your network now have to sign in. You decide about your own network.')}
          </legend>
          {options.map((option) => (
            <label
              key={option.value}
              className={cn(
                'flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors duration-150',
                'focus-within:ring-2 focus-within:ring-accent-500/60',
                mode === option.value
                  ? 'border-accent-500/50 bg-accent-500/10'
                  : 'border-surface-700/70 hover:border-surface-600'
              )}
            >
              <input
                type="radio"
                name="mode"
                value={option.value}
                checked={mode === option.value}
                onChange={() => {
                  setMode(option.value);
                  setError(null);
                }}
                aria-describedby={`choice-${option.value}`}
                className="mt-0.5 h-4 w-4 shrink-0 accent-accent-500 focus:outline-none"
              />
              <span>
                <span className="block text-sm font-medium text-surface-50">{option.label}</span>
                <span id={`choice-${option.value}`} className="mt-1 block text-xs leading-relaxed text-surface-400">
                  {option.hint}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        {needsPassword && (
          <>
            <PasswordInput
              id="password"
              label={t('password', 'Password')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
            <PasswordInput
              id="confirm-password"
              label={t('confirmPassword', 'Repeat password')}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              required
            />
          </>
        )}

        {status.usesEnv && (
          <div className="space-y-2">
            <p className="text-xs leading-relaxed text-surface-300">
              {t(
                'choice.env',
                'You run Prunerr from environment variables, so add this to the container too. Your choice applies straight away, and Prunerr reminds you until the variable is there.'
              )}
            </p>
            <EnvLines lines={[`PRUNERR_ASK_PASSWORD=${mode === 'always' ? 'everywhere' : 'outside'}`]} />
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-ruby-text">
            {error}
          </p>
        )}

        <Button type="submit" isLoading={busy} className="min-h-[44px] w-full">
          {t('choice.submit', 'Continue')}
        </Button>
      </form>
      <p className="mt-5 text-xs leading-relaxed text-surface-400">
        {mode === 'local' && !created
          ? t('choice.laterPassword', 'Create the password for outside, or change this, in Settings > System.')
          : t('choice.later', 'You can change this in Settings > System.')}
      </p>
    </AuthCard>
  );
}
