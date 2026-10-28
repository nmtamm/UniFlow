import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Toasts, type ToastItem } from '@/components/ui';
import { ToastContext, type ToastType } from '@/hooks/useToast';

const VISIBLE_MS = 3800;
const FADE_MS = 250;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = nextId.current++;
    setToasts((list) => [...list.slice(-3), { id, message, type, leaving: false }]);
    setTimeout(() => {
      setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
      setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), FADE_MS);
    }, VISIBLE_MS);
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toasts toasts={toasts} />
    </ToastContext.Provider>
  );
}
