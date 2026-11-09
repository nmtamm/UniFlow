import { create } from 'zustand';
import type { ToastItem } from '@/components/ui';
import type { ToastType } from '@/hooks/useToast';

const VISIBLE_MS = 3800;
const FADE_MS = 250;

let nextToastId = 1;

export interface ToastState {
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType) => void;
  dismissToast: (id: number) => void;
  clearToasts: () => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  showToast: (message, type = 'info') => {
    const id = nextToastId++;
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { id, message, type, leaving: false }],
    }));

    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)),
      }));
      setTimeout(() => {
        get().dismissToast(id);
      }, FADE_MS);
    }, VISIBLE_MS);
  },
  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
  clearToasts: () => {
    set({ toasts: [] });
  },
}));
