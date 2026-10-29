import { create } from 'zustand';
import type { Session } from '@/types';

const STORAGE_KEY = 'uniflow.session';

export function readStoredSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed || !parsed.role || !parsed.member || typeof parsed.member.name !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private mode
  }
}

export interface SessionState {
  session: Session | null;
  signIn: (session: Session, remember: boolean) => void;
  signOut: () => void;
  setSession: (session: Session | null) => void;
  syncFromStorage: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  session: readStoredSession(),
  signIn: (next, remember) => {
    clearStoredSession();
    try {
      (remember ? localStorage : sessionStorage).setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable
    }
    set({ session: next });
  },
  signOut: () => {
    clearStoredSession();
    set({ session: null });
  },
  setSession: (session) => {
    set({ session });
  },
  syncFromStorage: () => {
    set({ session: readStoredSession() });
  },
}));
