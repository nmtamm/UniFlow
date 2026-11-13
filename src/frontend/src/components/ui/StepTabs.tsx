import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

interface StepTabsProps<T extends string> {
  tabs: Array<{ value: T; label: ReactNode; step?: number; extra?: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  /** Tabs share the row width equally. */
  stretch?: boolean;
}

export function StepTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  stretch,
}: StepTabsProps<T>) {
  return (
    <div className={cn('step-tabs', stretch && 'stretch')} role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          className="step-tab"
          aria-selected={tab.value === value}
          onClick={() => onChange(tab.value)}
        >
          {tab.step !== undefined && <span className="step-num">{tab.step}</span>}
          <span>{tab.label}</span>
          {tab.extra}
        </button>
      ))}
    </div>
  );
}
