import type { ReactNode } from 'react';
import { Toasts } from '@/components/ui';
import { useToastStore } from '@/stores/toastStore';

export function ToastProvider({ children }: { children: ReactNode }) {
  const toasts = useToastStore((s) => s.toasts);
  return (
    <>
      {children}
      <Toasts toasts={toasts} />
    </>
  );
}
