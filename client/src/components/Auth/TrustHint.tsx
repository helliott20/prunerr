import { useTranslation } from 'react-i18next';
import type { ConnectionTrust } from '@/services/auth';

/** Says who else gets in when connections like this one skip the password. */
export function TrustHint({ trust }: { trust: ConnectionTrust }) {
  const { t } = useTranslation('auth');
  const has = (kind: ConnectionTrust['kinds'][number]) => trust.kinds.includes(kind);
  return (
    <>
      {has('tailscale') && t('trust.tailscale', 'Every device on your Tailscale or Headscale network gets in.')}{' '}
      {has('network') && t('trust.network', 'Every device on the same network as this one gets in.')}{' '}
      {has('name') && t('trust.name', 'Prunerr will also trust the name you opened it by.')}{' '}
      {has('hidden') &&
        t(
          'trust.hidden',
          'Docker hides where this connection comes from, so anyone who reaches Prunerr the same way gets in too. Only choose this if Prunerr can’t be reached from the internet.'
        )}
    </>
  );
}
