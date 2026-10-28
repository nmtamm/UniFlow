import type { Member, Role } from '@/types';
import { useSession } from './useSession';

export interface RoleInfo {
  role: Role;
  isManager: boolean;
  isMember: boolean;
  /** The signed-in person. */
  member: Member;
}

/**
 * The single place that answers "manager or member?". Pages and features branch on this
 * instead of having separate manager and member versions. Only valid inside signed-in routes.
 */
export function useRole(): RoleInfo {
  const { session } = useSession();
  if (!session) throw new Error('useRole requires a signed-in session');
  return {
    role: session.role,
    isManager: session.role === 'manager',
    isMember: session.role === 'member',
    member: session.member,
  };
}
