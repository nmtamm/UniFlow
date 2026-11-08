import { useToastStore } from '@/stores/toastStore';

export type ToastType = 'success' | 'info' | 'warn';

export interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
}

export function useToast(): ToastContextValue['showToast'] {
  return useToastStore((s) => s.showToast);
}
