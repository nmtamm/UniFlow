import type { ReactNode } from 'react';
import { Tag } from '@/components/ui';
import type { Tone } from '@/types';

interface TopbarProps {
  title: string;
  /** Grey pill after the title, e.g. the scope or channel. */
  subtitle?: ReactNode;
  /** Role-context badge, e.g. "Manager view · All team tasks". */
  badge?: { text: string; tone: Tone };
  actions?: ReactNode;
}

export function Topbar({ title, subtitle, badge, actions }: TopbarProps) {
  return (
    <header className="topbar">
      <h1 className="topbar-title">{title}</h1>
      {subtitle && <span className="topbar-sub">{subtitle}</span>}
      {badge && <Tag tone={badge.tone}>{badge.text}</Tag>}
      <div className="topbar-rule" />
      {actions && <div className="topbar-actions">{actions}</div>}
    </header>
  );
}
