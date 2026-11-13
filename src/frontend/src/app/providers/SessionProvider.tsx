import type { ReactNode } from 'react';

/** Provides session context (managed by Zustand useSessionStore). */
export function SessionProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
