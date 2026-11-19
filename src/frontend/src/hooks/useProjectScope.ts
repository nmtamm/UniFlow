import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import type { Project, ProjectId, ProjectScope } from '@/types';

export interface ProjectScopeValue {
  scope: ProjectScope;
  setScope: (scope: ProjectScope) => void;
  isAll: boolean;
  /** The selected project, or null in the "All projects" view. */
  activeProject: Project | null;
  /** Ids of every project the current view covers. */
  projectIds: ProjectId[];
  projects: Project[];
  /** "CS300_Project" or "All Projects". */
  label: string;
}

export function useProjectScope(userId?: string | number): ProjectScopeValue {
  const { data: projects = [] } = useQuery<Project[]>({
    queryKey: queryKeys.projects,
    queryFn: () => api.projects.listProjects(userId !== undefined && userId !== '' ? (typeof userId === 'number' ? userId : Number(userId) || 1) : undefined),
  });
  const chosen = useProjectScopeStore((s) => s.chosenScope);
  const setScope = useProjectScopeStore((s) => s.setScope);

  return useMemo(() => {
    const valid = chosen === 'ALL' || projects.some((p) => p.id === chosen);
    const scope: ProjectScope = valid && chosen ? chosen : (projects[0]?.id ?? 'ALL');
    const isAll = scope === 'ALL';
    const activeProject = isAll ? null : (projects.find((p) => p.id === scope) ?? null);
    return {
      scope,
      setScope,
      isAll,
      activeProject,
      projectIds: isAll ? projects.map((p) => p.id) : [scope],
      projects,
      label: isAll ? 'All Projects' : scope,
    };
  }, [chosen, projects, setScope]);
}
