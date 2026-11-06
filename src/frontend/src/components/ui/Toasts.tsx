import type { ToastType } from '@/hooks/useToast';
import { cn } from '@/utils/cn';

export interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  leaving: boolean;
}

const ICON: Record<ToastType, string> = { success: '✓', warn: '!', info: 'i' };

export function Toasts({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div className="toast-viewport" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={cn('toast', toast.type, toast.leaving && 'leaving')}>
          <span className="toast-icon" aria-hidden="true">
            {ICON[toast.type]}
          </span>
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
