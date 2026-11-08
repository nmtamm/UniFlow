import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api, queryKeys } from '@/services/api';
import type { Member } from '@/types';
import { useProjectScope } from './useProjectScope';

export function useMembers() {
  return useQuery({ queryKey: queryKeys.members, queryFn: api.projects.listMembers });
}

/** Looks up members by id; unknown ids resolve to undefined. */
export function useMemberLookup(): (id: string | null | undefined) => Member | undefined {
  const { data: members = [] } = useMembers();
  return useMemo(() => {
    const byId = new Map(members.map((m) => [m.id, m]));
    return (id) => (id ? byId.get(id) : undefined);
  }, [members]);
}

/** Members of the projects in the current view. */
export function useScopeMembers(): Member[] {
  const { projectIds } = useProjectScope();
  const { data: members = [] } = useMembers();
  const { data: projectMembers } = useQuery({
    queryKey: queryKeys.projectMembers,
    queryFn: api.projects.listProjectMembers,
  });
  return useMemo(() => {
    if (!projectMembers) return members;
    const ids = new Set(projectIds.flatMap((id) => projectMembers[id] ?? []));
    return members.filter((m) => ids.has(m.id));
  }, [members, projectMembers, projectIds]);
}
