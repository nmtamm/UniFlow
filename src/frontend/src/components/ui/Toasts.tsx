import type { ToastType } from '@/hooks/useToast';
import { cn } from '@/utils/cn';
import { Icon, type IconName } from './Icon';

export interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  leaving: boolean;
}

const ICON: Record<ToastType, IconName> = {
  success: 'check',
  warn: 'alertTriangle',
  info: 'info',
};

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss?: (id: number) => void;
}) {
  return (
    <div className="toast-viewport" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={cn('toast', toast.type, toast.leaving && 'leaving')}>
          <span className="toast-icon" aria-hidden="true">
            <Icon name={ICON[toast.type]} size={13} strokeWidth={2.4} />
          </span>
          <span className="toast-message">{toast.message}</span>
          {onDismiss && (
            <button
              type="button"
              className="toast-close"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
