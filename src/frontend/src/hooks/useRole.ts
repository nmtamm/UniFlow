import { useQuery } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import type { Member, Role, ProjectMember } from '@/types';
import { useProjectScope } from './useProjectScope';
import { useSession } from './useSession';

export interface RoleInfo {
  isManager: boolean;
  project_id: string;
}

/**
 * The single place that answers "manager or member?". Pages and features branch on this
 * instead of having separate manager and member versions. Only valid inside signed-in routes.
 * Scope-aware: a user can be a manager in one project and a member in another.
 */

export function useRole() {
  const { session } = useSession();
  if (!session) throw new Error('useRole requires a signed-in session');

  const user_id = session.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope, isAll } = useProjectScope(user_id);
  const numericProjectId = Number(scope);

  const { data: roleData, isLoading } = useQuery({
    queryKey: ['projectRole', user_id, numericProjectId],
    queryFn: () => api.projects.listProjectRoles(user_id, numericProjectId),
    enabled: !isAll && !Number.isNaN(user_id) && !Number.isNaN(numericProjectId),
  });

  // Handles both raw string ("manager") and object ({ role: "manager" }) responses
  const roleString = typeof roleData === 'string' ? roleData : (roleData?.role ?? '');
  const isManager = roleString.toLowerCase() === 'manager';

  return {
    isManager,
    isLoading,
    project_id: scope,
    member: session.member,
    role: roleString,
  };
}
