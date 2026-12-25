import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ChoiceCardProps {
  name: string;
  value: string;
  checked: boolean;
  onSelect: () => void;
  label: string;
  hint: ReactNode;
}

/** One option of a radio group, on the first-time screens. */
export function ChoiceCard({ name, value, checked, onSelect, label, hint }: ChoiceCardProps) {
  const hintId = `${name}-${value}`;
  return (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors duration-150',
        'focus-within:ring-2 focus-within:ring-accent-500/60',
        checked ? 'border-accent-500/50 bg-accent-500/10' : 'border-surface-700/70 hover:border-surface-600'
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onSelect}
        aria-describedby={hintId}
        className="mt-0.5 h-4 w-4 shrink-0 accent-accent-500 focus:outline-none"
      />
      <span>
        <span className="block text-sm font-medium text-surface-50">{label}</span>
        <span id={hintId} className="mt-1 block text-xs leading-relaxed text-surface-400">
          {hint}
        </span>
      </span>
    </label>
  );
}
