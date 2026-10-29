import { useSessionStore } from '@/stores/sessionStore';
import type { Session } from '@/types';

export interface SessionContextValue {
  session: Session | null;
  /** `remember` keeps the session across browser restarts. */
  signIn: (session: Session, remember: boolean) => void;
  signOut: () => void;
}

export function useSession(): SessionContextValue {
  const session = useSessionStore((s) => s.session);
  const signIn = useSessionStore((s) => s.signIn);
  const signOut = useSessionStore((s) => s.signOut);
  return { session, signIn, signOut };
}
