import { useTranslation } from 'react-i18next';
import { Input, type InputProps } from '@/components/common/Input';
import { isMasked } from '@/lib/savedSecrets';

interface SecretInputProps extends Omit<InputProps, 'value' | 'onChange'> {
  value: string | undefined;
  /** What the server sent. When that is masked, emptying the field goes back to it. */
  saved: string | undefined;
  onValueChange: (value: string) => void;
  /** Offers to take the saved value away, for the ones that are optional. */
  removeLabel?: string;
}

/** A key or token field. A saved one is never shown, only that there is one. */
export function SecretInput({ value = '', saved, onValueChange, removeLabel, placeholder, ...props }: SecretInputProps) {
  const { t } = useTranslation('settings');
  const kept = isMasked(value);
  return (
    <div className="space-y-1.5">
      <Input
        {...props}
        value={kept ? '' : value}
        onChange={(event) => onValueChange(event.target.value || (isMasked(saved) ? saved! : ''))}
        placeholder={kept ? t('secrets.saved', 'Saved. Type here to replace it') : placeholder}
      />
      {kept && removeLabel && (
        <button
          type="button"
          onClick={() => onValueChange('')}
          className="min-h-11 text-[11.5px] font-medium text-surface-400 underline-offset-2 hover:text-ruby-text hover:underline lg:min-h-0"
        >
          {removeLabel}
        </button>
      )}
    </div>
  );
}
