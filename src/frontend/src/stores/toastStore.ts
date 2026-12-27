import { create } from 'zustand';
import type { ToastItem } from '@/components/ui';
import type { ToastType } from '@/hooks/useToast';

const VISIBLE_MS = 3800;
const FADE_MS = 220;

let nextToastId = 1;
const autoTimers = new Map<number, ReturnType<typeof setTimeout>>();
const fadeTimers = new Map<number, ReturnType<typeof setTimeout>>();

function clearToastTimers(id: number) {
  const autoTimer = autoTimers.get(id);
  if (autoTimer) {
    clearTimeout(autoTimer);
    autoTimers.delete(id);
  }
  const fadeTimer = fadeTimers.get(id);
  if (fadeTimer) {
    clearTimeout(fadeTimer);
    fadeTimers.delete(id);
  }
}

export interface ToastState {
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType) => void;
  closeToast: (id: number) => void;
  dismissToast: (id: number) => void;
  clearToasts: () => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  showToast: (message, type = 'info') => {
    const id = nextToastId++;
    set((state) => {
      const kept = state.toasts.slice(-3);
      for (const dropped of state.toasts.slice(0, -3)) {
        clearToastTimers(dropped.id);
      }
      return {
        toasts: [...kept, { id, message, type, leaving: false }],
      };
    });

    const autoTimer = setTimeout(() => {
      autoTimers.delete(id);
      get().closeToast(id);
    }, VISIBLE_MS);
    autoTimers.set(id, autoTimer);
  },
  closeToast: (id) => {
    const existing = get().toasts.find((t) => t.id === id);
    if (!existing || existing.leaving) return;
    clearToastTimers(id);
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)),
    }));
    const fadeTimer = setTimeout(() => {
      fadeTimers.delete(id);
      get().dismissToast(id);
    }, FADE_MS);
    fadeTimers.set(id, fadeTimer);
  },
  dismissToast: (id) => {
    clearToastTimers(id);
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
  clearToasts: () => {
    for (const id of [...autoTimers.keys(), ...fadeTimers.keys()]) {
      clearToastTimers(id);
    }
    set({ toasts: [] });
  },
}));
