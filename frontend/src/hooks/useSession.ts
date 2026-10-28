import { createContext, useContext } from 'react';
import type { Session } from '@/types';

export interface SessionContextValue {
  session: Session | null;
  /** `remember` keeps the session across browser restarts. */
  signIn: (session: Session, remember: boolean) => void;
  signOut: () => void;
}

export const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
