import { useRef } from 'react';
import { cn } from '@/utils/cn';
import { formatShort, parseDate } from '@/utils/date';
import { Icon } from './Icon';

interface DateInputProps {
  /** 'YYYY-MM-DD', or null for no date. */
  value: string | null;
  /** Accessible name of the field. */
  label: string;
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
}

/**
 * Shows the date as "Oct 17, 2026" instead of the browser's locale-dependent mm/dd/yyyy box, and
 * opens the native calendar on click.
 */
export function DateInput({
  value,
  label,
  onChange,
  placeholder = 'Set a date',
  id,
  className,
  disabled = false,
}: DateInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = () => {
    if (disabled) return;
    const input = inputRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  };

  return (
    <div className="date-field">
      <button
        id={id}
        type="button"
        disabled={disabled}
        className={cn('date-field-btn', className)}
        aria-label={label}
        onClick={openPicker}
      >
        <Icon name="calendar" size={14} />
        <span>
          {value ? `${formatShort(value)}, ${parseDate(value).getFullYear()}` : placeholder}
        </span>
      </button>
      <input
        ref={inputRef}
        type="date"
        disabled={disabled}
        className="date-field-native"
        tabIndex={-1}
        aria-hidden="true"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
