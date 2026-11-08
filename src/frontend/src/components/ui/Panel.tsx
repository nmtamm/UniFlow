import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/utils/cn';

interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode;
  /** Shown at the right of the title row. */
  aside?: ReactNode;
}

/** White card used for page sections. */
export function Panel({ title, aside, className, children, ...rest }: PanelProps) {
  return (
    <section className={cn('panel', className)} {...rest}>
      {(title || aside) && (
        <div className="panel-title">
          <div className="row">{title}</div>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function PullQuote({ children }: { children: ReactNode }) {
  return (
    <div className="pullquote">
      <p>{children}</p>
    </div>
  );
}

export function EmptyState({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      {title && <strong>{title}</strong>}
      {children}
    </div>
  );
}
