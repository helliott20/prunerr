import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import type { SetupState } from '@/services/auth';
import { AuthCard } from './AuthCard';
import { EnvLines } from './EnvLines';

/** Prunerr isn't set up, and can't be from here right now. Says what to do. */
export function SetupBlocked({ setup, onRetry }: { setup: SetupState; onRetry: () => Promise<unknown> }) {
  const { t } = useTranslation('auth');
  const [busy, setBusy] = useState(false);
  const { trust, restartHelps } = setup;

  const retry = async () => {
    setBusy(true);
    await onRetry();
    setBusy(false);
  };

  return (
    <AuthCard title={restartHelps ? t('blocked.restartTitle', 'Restart Prunerr') : t('blocked.title', 'Not set up for here yet')}>
      <div className="space-y-4 text-sm leading-relaxed text-surface-300">
        {restartHelps ? (
          <p>
            {t(
              'blocked.restart',
              'Prunerr can only be set up from here in the first 15 minutes after it starts, so a stranger can’t claim it. Restart the container, then try again.'
            )}
          </p>
        ) : (
          <>
            <p>
              {trust?.kinds.includes('name')
                ? t(
                    'blocked.name',
                    'Prunerr doesn’t know the name {{name}} yet. Open it by its IP address instead, at home or over Tailscale.',
                    { name: window.location.hostname }
                  )
                : t('blocked.home', 'Open Prunerr at home by its IP address and create a password in Settings > System.')}
            </p>
            {trust && trust.networks.length > 0 && (
              <div className="space-y-2">
                <p>
                  {t(
                    'blocked.add',
                    'To get in from here without a password, add this to the networks in Settings > System:'
                  )}
                </p>
                <EnvLines lines={[trust.networks.join(', ')]} />
              </div>
            )}
          </>
        )}
        <Button isLoading={busy} onClick={() => void retry()} className="min-h-[44px] w-full">
          {t('retry', 'Try again')}
        </Button>
        <p className="text-xs text-surface-400">
          {t('blocked.env', 'Or set PRUNERR_PASSWORD on the container, restart it and sign in here with that.')}
        </p>
      </div>
    </AuthCard>
  );
}
