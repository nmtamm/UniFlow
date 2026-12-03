import type { ReactNode } from 'react';
import { SettingsHelp } from './SettingsHelp';

interface RuleCardProps {
  id: string;
  title: string;
  help: readonly string[];
  children: ReactNode;
  enabled?: boolean;
  onToggle?: (enabled: boolean) => void;
  disabled?: boolean;
}

export function RuleCard({
  id,
  title,
  help,
  children,
  enabled,
  onToggle,
  disabled,
}: RuleCardProps) {
  return (
    <section className="settings-rule" aria-labelledby={`${id}-title`}>
      <div className="settings-rule-head">
        <div className="settings-title-row">
          <h3 id={`${id}-title`}>{title}</h3>
          <SettingsHelp title={title} items={help} />
        </div>
        {onToggle && (
          <label className="project-rule-switch">
            <span aria-hidden="true">{enabled ? 'On' : 'Off'}</span>
            <input
              type="checkbox"
              role="switch"
              aria-labelledby={`${id}-title`}
              checked={enabled}
              disabled={disabled}
              onChange={(event) => onToggle(event.target.checked)}
            />
            <span className="project-rule-switch-track" aria-hidden="true" />
          </label>
        )}
      </div>
      <div className="settings-fields">{children}</div>
    </section>
  );
}
