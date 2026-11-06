import { useQuery } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import type { Member, Role } from '@/types';
import { useProjectScope } from './useProjectScope';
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
 * Scope-aware: a user can be a manager in one project and a member in another.
 */
export function useRole(): RoleInfo {
  const { session } = useSession();
  if (!session) throw new Error('useRole requires a signed-in session');

  const { scope } = useProjectScope();
  const { data: projectRoles = {} } = useQuery({
    queryKey: queryKeys.projectRoles,
    queryFn: api.projects.listProjectRoles,
  });

  const memberId = session.member.id;
  let role: Role;

  if (scope !== 'ALL') {
    role = projectRoles[scope]?.[memberId] ?? session.member.defaultRole ?? session.role;
  } else {
    const isManagerInAny = Object.values(projectRoles).some(
      (roles) => roles[memberId] === 'manager',
    );
    role = isManagerInAny ? 'manager' : (session.member.defaultRole ?? session.role);
  }

  return {
    role,
    isManager: role === 'manager',
    isMember: role === 'member',
    member: session.member,
  };
}
