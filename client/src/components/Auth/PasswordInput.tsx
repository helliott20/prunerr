import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/common/Input';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/services/auth';

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'name'> {
  /** Also its name. Password managers remember fields by it, so keep it stable. */
  id: string;
  label: string;
  autoComplete: 'current-password' | 'new-password';
}

/** Tells password managers what a generated password has to look like. */
const NEW_PASSWORD_RULES = {
  minLength: MIN_PASSWORD_LENGTH,
  maxLength: MAX_PASSWORD_LENGTH,
  passwordrules: `minlength: ${MIN_PASSWORD_LENGTH}; maxlength: ${MAX_PASSWORD_LENGTH};`,
};

/** A password field with a show/hide button. */
export function PasswordInput(props: PasswordInputProps) {
  const { t } = useTranslation('auth');
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <div className="relative">
      <Input
        name={props.id}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        {...(props.autoComplete === 'new-password' && NEW_PASSWORD_RULES)}
        {...props}
        type={visible ? 'text' : 'password'}
        className="min-h-[44px] pr-12"
      />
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
