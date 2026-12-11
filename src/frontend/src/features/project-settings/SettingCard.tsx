import { useId, type ReactNode } from 'react';
import { SettingsHelp } from './SettingsHelp';

export function SettingCard({
  title,
  help,
  aside,
  children,
}: {
  title: string;
  help: readonly string[];
  aside?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();

  return (
    <section className="setting-card" aria-labelledby={titleId}>
      <div className="setting-card-head">
        <div className="settings-title-row">
          <h2 id={titleId}>{title}</h2>
          <SettingsHelp title={title} items={help} />
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
