import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/common/Input';

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  id: string;
  label: string;
}

/** A password field with a show/hide button. */
export function PasswordInput(props: PasswordInputProps) {
  const { t } = useTranslation('auth');
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className="min-h-[44px] pr-12" />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? t('hidePassword', 'Hide password') : t('showPassword', 'Show password')}
        className="absolute bottom-0 right-0 flex h-11 w-11 items-center justify-center rounded-xl text-surface-400 transition-colors hover:text-surface-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/60"
      >
        <Icon className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
