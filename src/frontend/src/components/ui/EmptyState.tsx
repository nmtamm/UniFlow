import type { ReactNode } from 'react';
import type { MascotKey } from '@/assets/mascots';
import { cn } from '@/utils/cn';
import { Mascot, type MascotSize } from './Mascot';

export interface EmptyStateProps {
  title?: string;
  description?: ReactNode;
  mascot?: MascotKey;
  size?: MascotSize;
  action?: ReactNode;
  tone?: 'default' | 'pastel';
  className?: string;
  children?: ReactNode;
}

export function EmptyState({
  title,
  description,
  mascot,
  size = 'lg',
  action,
  tone,
  className,
  children,
}: EmptyStateProps) {
  const resolvedTone = tone ?? (mascot ? 'pastel' : 'default');

  return (
    <div
      className={cn(
        'empty-state',
        mascot && 'empty-state--with-mascot',
        resolvedTone === 'pastel' && 'empty-state--pastel',
        className,
      )}
    >
      {mascot && <Mascot name={mascot} size={size} className="empty-state-mascot" />}
      {title && <strong className="empty-state-title">{title}</strong>}
      {description && <p className="empty-state-description">{description}</p>}
      {children}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}
