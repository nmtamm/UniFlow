import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { readNavCache, writeNavCache } from '@/stores/projectScopeStore';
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
  const { scope, isAll, isLoading: projectsLoading } = useProjectScope(user_id);
  const numericProjectId = Number(scope);

  const { data: roleData, isLoading } = useQuery({
    queryKey: ['projectRole', user_id, numericProjectId],
    queryFn: () => api.projects.getProjectRole(user_id, numericProjectId),
    enabled: !isAll && !Number.isNaN(user_id) && !Number.isNaN(numericProjectId),
  });

  // Handles both raw string ("manager") and object ({ role: "manager" }) responses
  const liveRoleString = typeof roleData === 'string' ? roleData : (roleData?.role ?? '');
  const cachedRole =
    !isAll && !Number.isNaN(numericProjectId)
      ? (readNavCache(user_id)?.rolesByProject?.[numericProjectId] ?? '')
      : '';
  const roleString = liveRoleString || cachedRole;
  const isManager = roleString.toLowerCase() === 'manager';

  useEffect(() => {
    if (liveRoleString && !isAll && !Number.isNaN(numericProjectId)) {
      writeNavCache(user_id, { rolesByProject: { [numericProjectId]: liveRoleString } });
    }
  }, [user_id, numericProjectId, isAll, liveRoleString]);

  return {
    isManager,
    isLoading: (projectsLoading || isLoading) && !cachedRole,
    project_id: scope,
    member: session.member,
    role: roleString,
  };
}
