import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { useToast } from '@/components/common/Toast';
import { TrustHint } from '@/components/Auth/TrustHint';
import { authErrorMessage } from '@/components/Auth/authErrors';
import { AUTH_STATUS_KEY, authApi, type SignedInStatus } from '@/services/auth';
import { SegmentedControl } from './SegmentedControl';

const toText = (networks: string[]) => networks.join(', ');
const toList = (text: string) => text.split(/[\s,]+/).filter(Boolean);

/** Who is asked for the password: everyone, or only people outside these networks. */
export function AccessForm({ status }: { status: SignedInStatus }) {
  const { t } = useTranslation('auth');
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const { mode, networks } = status.access;
  const fromEnv = status.accessFromEnv;

  const [text, setText] = useState(toText(networks));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = toText(toList(text)) !== toText(networks);
  const isDefault = toText(toList(text)) === toText(status.defaultNetworks);

  const hasTailscale = status.tailscaleNetworks.every((network) => toList(text).includes(network));

  const save = async (next: SignedInStatus['access']) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.setAccess(next);
      const updated = await queryClient.fetchQuery({
        queryKey: AUTH_STATUS_KEY,
        queryFn: authApi.status,
        staleTime: 0,
      });
      if (updated.access) setText(toText(updated.access.networks));
      addToast({ type: 'success', title: t('access.saved', 'Saved') });
    } catch (err) {
      setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void save({ mode, networks: toList(text) });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[13.5px] font-medium text-surface-100">{t('access.label', 'Ask for the password')}</p>
          {fromEnv.mode ? (
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-surface-400">
              {t('access.fromEnv', 'Set by {{name}} on the container. Change it there.', { name: 'PRUNERR_ASK_PASSWORD' })}
            </p>
          ) : !status.passwordSet && (
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-surface-400">
              {t('access.needsPassword', 'Create a password below to ask for it everywhere.')}
            </p>
          )}
        </div>
        <SegmentedControl
          value={mode}
          ariaLabel={t('access.label', 'Ask for the password')}
          // Unsaved network edits stay in the field rather than going along.
          onChange={(next) => next !== mode && void save({ mode: next, networks })}
          options={[
            { value: 'local', label: t('access.local', 'Outside my network'), disabled: fromEnv.mode },
            { value: 'always', label: t('access.always', 'Everywhere'), disabled: fromEnv.mode || !status.passwordSet },
          ]}
        />
      </div>

      {mode === 'local' && (
        <div className="flex flex-col gap-2">
          <label htmlFor="local-networks" className="block text-sm font-medium text-surface-200">
            {t('access.networks', 'Networks and names that don’t need it')}
          </label>
          <textarea
            id="local-networks"
            aria-describedby="local-networks-hint"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={4}
            readOnly={fromEnv.networks}
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            data-1p-ignore
            className="input min-h-[44px] w-full resize-y font-mono text-[13px] leading-relaxed read-only:opacity-70"
          />
          <p id="local-networks-hint" className="text-[12.5px] leading-relaxed text-surface-400">
            {fromEnv.networks && (
              <>
                {t('access.fromEnv', 'Set by {{name}} on the container. Change it there.', { name: 'PRUNERR_LOCAL_NETWORKS' })}{' '}
              </>
            )}
            {status.localAccess || status.trust
              ? t('access.connectedLocal', 'This browser connects from {{address}}.', { address: status.clientAddress })
              : t(
                  'access.connectedOther',
                  'This browser connects from {{address}} and still needs the password. A proxy, a public address or Docker hiding where it comes from can cause that.',
                  { address: status.clientAddress }
                )}{' '}
            {t(
              'access.warning',
              'Anyone on these networks can delete media, change settings and see your service keys.'
            )}
          </p>
        </div>
      )}

      {mode === 'local' && status.trust && !changed && (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-accent-500/30 bg-accent-500/10 p-4">
          <p className="text-[12.5px] leading-relaxed text-surface-200">
            <span className="mb-1 block text-[13.5px] font-medium text-surface-50">
              {t('trust.title', 'This connection still needs the password')}
            </span>
            <TrustHint trust={status.trust} />
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={busy}
            className="min-h-[44px] w-full sm:w-auto"
            onClick={() => void save({ mode, networks: [...networks, ...(status.trust?.networks ?? [])] })}
          >
            {t('trust.allow', 'Stop asking here')}
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-ruby-text">
          {error}
        </p>
      )}

      {mode === 'local' && !fromEnv.networks && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {(changed || !isDefault) && (
            <Button type="submit" size="sm" disabled={!changed} isLoading={busy} className="min-h-[44px] w-full sm:w-auto">
              {t('access.save', 'Save networks')}
            </Button>
          )}
          {!hasTailscale && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[44px] w-full sm:w-auto"
              onClick={() => setText(toText([...toList(text), ...status.tailscaleNetworks]))}
            >
              {t('access.addTailscale', 'Add Tailscale / Headscale')}
            </Button>
          )}
          {!isDefault && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[44px] w-full sm:w-auto"
              onClick={() => setText(toText(status.defaultNetworks))}
            >
              {t('access.reset', 'Use all private networks')}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
