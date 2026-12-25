import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { AUTH_STATUS_KEY, authApi } from '@/services/auth';
import { EnvLines } from './EnvLines';

/**
 * For installs run from environment variables: stays up until the choice of who
 * needs the password is in the environment too. It applies in the meantime.
 */
export function EnvReminder() {
  const { t } = useTranslation('auth');
  const { data: status } = useQuery({
    queryKey: AUTH_STATUS_KEY,
    queryFn: authApi.status,
    staleTime: Infinity,
  });
  if (!status?.envNeeded?.length) return null;

  return (
    <section
      aria-label={t('env.label', 'Environment setting missing')}
      className="flex shrink-0 gap-3 border-b border-accent-500/30 bg-accent-500/10 px-4 py-3 lg:px-8"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2 text-[13px] leading-relaxed text-surface-200">
        <p>
          {t(
            'env.missing',
            'Who needs the password isn’t set in your container yet. Prunerr is using the choice saved here. Add this to the container and restart it:'
          )}
        </p>
        <EnvLines lines={status.envNeeded} />
      </div>
    </section>
  );
}
