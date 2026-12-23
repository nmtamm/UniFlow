import { avatarColorFor } from '@/utils/account';
import { create } from 'zustand';
import type { Session } from '@/types';
import { useModalsStore } from './modalsStore';
import { useProjectScopeStore } from './projectScopeStore';

const STORAGE_KEY =
  import.meta.env.MODE === 'prototype'
    ? 'uniflow.prototype.session'
    : 'uniflow.session';

export function readStoredSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed || !parsed.role || !parsed.member || typeof parsed.member.name !== 'string') {
      return null;
    }
    return import.meta.env.MODE === 'prototype' ? parsed : { ...parsed, member: { ...parsed.member, avatarColor: avatarColorFor(parsed.member.name) } };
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
  signIn: (session: Session, remember?: boolean) => void;
  signOut: () => void;
  setSession: (session: Session | null) => void;
  syncFromStorage: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  session: readStoredSession(),
  signIn: (next) => {
    clearStoredSession();
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable
    }
    useModalsStore.getState().resetModals();
    useProjectScopeStore.getState().resetScope();
    set({ session: next });
  },
  signOut: () => {
    clearStoredSession();
    useModalsStore.getState().resetModals();
    useProjectScopeStore.getState().resetScope();
    set({ session: null });
  },
  setSession: (session) => {
    set({ session });
  },
  syncFromStorage: () => {
    set({ session: readStoredSession() });
  },
}));
