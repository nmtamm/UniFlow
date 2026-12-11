import { useState, type ReactNode } from 'react';
import { Select } from '@/components/ui';
import { splitDuration, toMinutes, type DurationUnit } from './logic';

const UNIT_OPTIONS = [
  { value: 'minutes', label: 'minutes' },
  { value: 'hours', label: 'hours' },
  { value: 'days', label: 'days' },
];

export function SettingsField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="project-settings-field">
      <label className="setting-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="setting-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface DurationFieldProps {
  id: string;
  label: string;
  /** The stored value. Every cadence in this app is kept in whole minutes. */
  minutes: number;
  onChange: (minutes: number) => void;
  disabled?: boolean;
  error?: string;
}

export function DurationField({
  id,
  label,
  minutes,
  onChange,
  disabled,
  error,
}: DurationFieldProps) {
  const initial = splitDuration(minutes);
  const [unit, setUnit] = useState<DurationUnit>(initial.unit);
  const [text, setText] = useState(String(initial.value));
  const [synced, setSynced] = useState(minutes);

  // Follow the stored value when something else changes it — a discard, or a fresh read.
  if (!Object.is(minutes, synced)) {
    const next = splitDuration(minutes);
    setSynced(minutes);
    setUnit(next.unit);
    setText(Number.isFinite(next.value) ? String(next.value) : '');
  }

  const commit = (nextText: string, nextUnit: DurationUnit) => {
    const value = Number(nextText);
    const next =
      nextText.trim() === '' || !Number.isFinite(value)
        ? Number.NaN
        : toMinutes({ value, unit: nextUnit });
    setSynced(next);
    onChange(next);
  };

  return (
    <SettingsField id={id} label={label} error={error}>
      <div className="project-settings-duration">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={text}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            setText(event.target.value);
            commit(event.target.value, unit);
          }}
        />
        <Select
          value={unit}
          onValueChange={(next) => {
            setUnit(next as DurationUnit);
            commit(text, next as DurationUnit);
          }}
          options={UNIT_OPTIONS}
          disabled={disabled}
          ariaLabel={`Unit for ${label.toLowerCase()}`}
        />
      </div>
    </SettingsField>
  );
}

interface CountFieldProps {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  max: number;
  disabled?: boolean;
  error?: string;
}

export function CountField({ id, label, value, onChange, max, disabled, error }: CountFieldProps) {
  const text = Number.isFinite(value) ? String(value) : '';

  return (
    <SettingsField id={id} label={label} error={error}>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        step={1}
        value={text}
        disabled={disabled}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => {
          const next = event.target.value.trim();
          onChange(next === '' ? Number.NaN : Number(next));
        }}
      />
    </SettingsField>
  );
}
